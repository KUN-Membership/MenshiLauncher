/* global document, history */
// 手動ダウンロード画面（配布サイトをそのまま開くウィンドウ）に案内を重ねて表示する preload。
// 外部サイトを開くので sandbox のまま動くよう、electron 以外のモジュールは読み込まない。
const { ipcRenderer } = require('electron')

const PREFIX = 'menshi-manual'

const STYLE = `
.${PREFIX}-banner {
    position: fixed; top: 0; left: 0; right: 0; z-index: 2147483646;
    display: flex; align-items: center; gap: 12px;
    padding: 10px 16px; background: #d9363e; color: #fff;
    font: bold 15px/1.5 'Yu Gothic UI', 'Meiryo', sans-serif;
    box-shadow: 0 2px 8px rgba(0,0,0,.4);
}
.${PREFIX}-banner code {
    background: rgba(0,0,0,.25); padding: 1px 6px; border-radius: 4px;
    font: inherit; font-family: Consolas, monospace;
}
.${PREFIX}-back {
    position: fixed; left: 12px; bottom: 12px; z-index: 2147483646;
    padding: 8px 14px; background: #fff; color: #000; cursor: pointer;
    border: 2px solid #d9363e; border-radius: 6px;
    font: 14px/1.4 'Yu Gothic UI', 'Meiryo', sans-serif;
}
.${PREFIX}-back:hover { background: #ffe066; }
.${PREFIX}-overlay {
    position: fixed; inset: 0; z-index: 2147483647;
    display: flex; align-items: center; justify-content: center;
    background: rgba(0,0,0,.55);
}
.${PREFIX}-dialog {
    min-width: 360px; max-width: 520px; padding: 24px 28px;
    background: #fff; color: #222; border-radius: 10px; text-align: center;
    font: 15px/1.6 'Yu Gothic UI', 'Meiryo', sans-serif;
    box-shadow: 0 10px 30px rgba(0,0,0,.4);
}
.${PREFIX}-dialog h2 { margin: 0 0 8px; font-size: 20px; }
.${PREFIX}-dialog.success h2 { color: #2f9e44; }
.${PREFIX}-dialog.error h2 { color: #d9363e; }
.${PREFIX}-dialog p { margin: 6px 0; word-break: break-all; }
.${PREFIX}-dialog button {
    margin-top: 14px; padding: 8px 20px; cursor: pointer;
    background: #1c7ed6; color: #fff; border: 0; border-radius: 6px;
    font: bold 14px 'Yu Gothic UI', 'Meiryo', sans-serif;
}
`

let manualWindowIndex = null
let artifact = null

function onReady(fn) {
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', fn, { once: true })
    } else {
        fn()
    }
}

function el(tag, className, text) {
    const e = document.createElement(tag)
    if (className) e.className = className
    if (text != null) e.textContent = text
    return e
}

function formatKB(bytes) {
    return `${Math.round(bytes / 1024).toLocaleString()} KB`
}

// 画面中央のダイアログ。buttonLabel を渡すとボタンを出し、押すと onButton を呼んで閉じる
function showDialog({ type = '', title, lines = [], buttonLabel, onButton }) {
    closeDialog()
    const overlay = el('div', `${PREFIX}-overlay`)
    overlay.id = `${PREFIX}-overlay`
    const dialog = el('div', `${PREFIX}-dialog ${type}`)
    dialog.appendChild(el('h2', null, title))
    const paragraphs = lines.map(line => dialog.appendChild(el('p', null, line)))
    if (buttonLabel) {
        const button = el('button', null, buttonLabel)
        button.addEventListener('click', () => {
            closeDialog()
            if (onButton) onButton()
        })
        dialog.appendChild(button)
    }
    overlay.appendChild(dialog)
    document.body.appendChild(overlay)
    return paragraphs
}

function closeDialog() {
    const old = document.getElementById(`${PREFIX}-overlay`)
    if (old) old.remove()
}

function showGuide() {
    if (document.getElementById(`${PREFIX}-banner`)) return

    const style = el('style', null, STYLE)
    document.head.appendChild(style)

    const banner = el('div', `${PREFIX}-banner`)
    banner.id = `${PREFIX}-banner`
    banner.append('メンシランチャー: このページから ')
    banner.appendChild(el('code', null, artifact.manual.name))
    banner.append(' をダウンロードしてください')
    document.body.appendChild(banner)

    const back = el('div', `${PREFIX}-back`, '戻る')
    back.addEventListener('click', () => history.back())
    document.body.appendChild(back)
}

// 案内情報をメインプロセスから受け取る（ページを読み込むたびに届く）
ipcRenderer.on('manual-data', (event, data, index) => {
    artifact = data
    manualWindowIndex = index
    onReady(showGuide)
})

// ダウンロードの進捗表示。同時に複数ダウンロードされても最後のものを表示する
let progressLine = null
ipcRenderer.on('download-start', (event, data) => {
    // ダウンロード中にページが遷移して表示が消えないようにする
    ipcRenderer.send('preventManualWindowRedirect', manualWindowIndex, true)
    onReady(() => {
        [progressLine] = showDialog({
            title: 'ダウンロード中',
            lines: [`${formatKB(data.received)} / ${formatKB(data.total)}`, data.name],
        })
    })
})

ipcRenderer.on('download-progress', (event, data) => {
    if (progressLine) {
        progressLine.textContent = `${formatKB(data.received)} / ${formatKB(data.total)}`
    }
})

ipcRenderer.on('download-end', (event, data) => {
    progressLine = null
    const allowRedirect = () => ipcRenderer.send('preventManualWindowRedirect', manualWindowIndex, false)
    onReady(() => {
        if (data.state === 'completed') {
            showDialog({
                type: 'success',
                title: 'ダウンロード完了',
                lines: [data.name, 'ランチャーに戻って、もう一度プレイを押してください。'],
                buttonLabel: 'ウィンドウを閉じる',
                onButton: () => ipcRenderer.send('closeManualWindow', manualWindowIndex),
            })
        } else if (data.state === 'hash-failed') {
            showDialog({
                type: 'error',
                title: '違うファイルをダウンロードしています',
                lines: [
                    `必要なのは ${data.name} です。`,
                    'バージョンやローダー（Forge / Fabric）が合っているか確認して、もう一度ダウンロードしてください。',
                ],
                buttonLabel: 'OK',
                onButton: allowRedirect,
            })
        } else {
            showDialog({
                type: 'error',
                title: 'ダウンロードに失敗しました',
                lines: ['しばらく時間を置いてから、もう一度お試しください。'],
                buttonLabel: 'OK',
                onButton: allowRedirect,
            })
        }
    })
})
