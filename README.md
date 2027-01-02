# 跟读提词器

iPhone 网页提词器：前置摄像头录像，稿子跟着你的声音滚动，卡壳重念会自己滚回去，录制时长随时可见。语音识别在手机本地跑，声音和视频不上传。

## 直接用
iPhone 用 Safari 打开 https://sakisam.github.io/teleprompter/ ，点「分享 → 添加到主屏幕」。

## 在电脑上跑
需要 [Bun](https://bun.sh) 和 openssl（macOS 自带），不用装依赖：

```sh
git clone https://github.com/SAKISAM/teleprompter.git
cd teleprompter
bun serve.js
```

手机连同一个 Wi-Fi，用 Safari 打开终端里打印的 https 地址。证书是本机生成的，第一次要点「显示详细信息 → 访问此网站」。只在这台电脑上试，打开 https://localhost:8443 。换端口：`PORT=9000 bun serve.js`。

## 稿子多设备同步
稿子存在你自己的 GitHub **私有**仓库的 `scripts.json` 里。

1. 建一个私有仓库，例如 `teleprompter-scripts`
2. 建一个 [fine-grained token](https://github.com/settings/personal-access-tokens/new)：只选这个仓库，权限 Contents 设为 Read and write
3. 电脑上打开「稿子库」，填仓库和令牌；再点「连接另一台设备」，手机扫码

令牌只存在各设备的浏览器里，只发给 api.github.com。同一篇稿子在两边同时改，以最后改的为准。

## 文件
- `store.js`：稿子库和同步
- `mp4fix.js`：修复 Safari 录像里的坏帧时长（画面定住、声音照走）
- `align.js`：跟读定位（顺念、漏念、加词、重念、跳段）
- `app.js` / `index.html`：界面、录像、计时提醒
- `asr-worker.js` / `mic-worklet.js`：本地语音识别，和录像共用一路麦克风
- `engine/`：第三方引擎和模型

## 第三方
[sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx)（Apache-2.0）、[streaming-zipformer-zh-14M](https://huggingface.co/csukuangfj/sherpa-onnx-streaming-zipformer-zh-14M-2023-02-23) 模型、[pinyin-pro](https://github.com/zh-lx/pinyin-pro)（MIT）、[qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator)（MIT）。
