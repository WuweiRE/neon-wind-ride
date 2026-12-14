# 霓虹追风 · Neon Wind Ride

**[▶ 在浏览器里骑一局](https://wuweire.github.io/neon-wind-ride/)**　·　[下载单文件游戏](https://raw.githubusercontent.com/WuweiRE/neon-wind-ride/main/index.html)

别人骑车穿过向日葵花田。我这辆车后面多了个外卖箱，订单写着「把落日送到城里」。

这是一款单人 WebGL 骑行小游戏。沿着霓虹高架骑完约 1.1 公里，穿过 9 个金色光圈，在 100 秒内到达终点。想拿 S，就要集齐全部核心，58 秒内送达。

## 我让 DeepSeek 改个画风，它给我找了份夜班

[![Astra 花田和 DeepSeek 夜骑画面对照](video/cover.jpg)](https://wuweire.github.io/neon-wind-ride/video/astra-vs-deepseek.mp4)

**[播放 85 秒对比片](https://wuweire.github.io/neon-wind-ride/video/astra-vs-deepseek.mp4)** · [下载 MP4](https://raw.githubusercontent.com/WuweiRE/neon-wind-ride/main/video/astra-vs-deepseek.mp4) · 1920 × 1080 / 30 fps

- **A** 来自 eddieliugd 公开的 [Sunwind 网页试玩](https://sunwind-cycling-h7k9.tokengremlin.chatgpt.site/)。Astra 署名依据[原作者介绍](https://www.bilibili.com/video/BV1crCfzaERV/)。片中节选重新录制的试玩画面用于比较与评论，仓库游戏没有使用 A 的代码和素材。
- **B** 是本仓库的《霓虹追风》。最初的要求是「你好，能否参考这个视频的思路，用blender制作一个赛博朋克版本的。主角改为骑电瓶车」。DeepSeek V4.1 Flash 在 Max 思考档把骑行者改成夜班外卖员，湖泊改成冷却液湖。补充能实际操作的需求后，High 档用 Three.js 重写了可玩版。
- **怎么录的**　浏览器键盘输入由脚本控制。按键和表速按实录数据重绘。两次按下 W 的 3.7 秒后，游戏分别显示 35 和 113 km/h，差异来自各自的速度设定。两作题目和制作流程不同，适合比较改编效果，不能拿车速衡量模型能力。

| 时间 | 片段 |
| --- | --- |
| 00:00 | Astra 花田与赛博夜骑，原始需求和 DeepSeek 的理解 |
| 00:17.5 | DeepSeek 自剪 Blender 动画，连续 20 秒，保留原配乐 |
| 00:37.5 | 补充可玩要求，动画与 WebGL 同机位对照，修复路面过曝 |
| 00:50 | 对齐 W 键，实录加速、刹车、切视角、收集和冲线。最后冲刺为 1.5 倍速 |
| 01:12.5 | 游戏结算与对比点评。36.99 秒，9/9，S 级，8174 分 |

## 先上车

| 按键 | 操作 |
| --- | --- |
| W / ↑ | 加速，松开后滑行 |
| S / ↓ | 刹车 |
| A、D / ←、→ | 左右转向 |
| V | 在追风、贴地和航拍之间切换 |
| R / M | 重开 / 切换声音 |

建议使用支持 WebGL 2 的桌面浏览器，手机横屏有触控按钮。第一次操作后才会启用声音。开始时先向右偏一点，收下第一枚核心。

## 从动画到游戏

第一版用 Blender 做了段概念片。补上「我要能骑的」这条需求后，DeepSeek V4.1 Flash 用 Three.js 重写了游戏和程序化美术。Codex 负责浏览器试玩、反馈修复、实录、剪辑和打包。没有把动画当作游戏背景。

- [车速与转向](src/sim.js) 用时间步进更新，松开油门后有滚阻和风阻。[配置](src/config.js) 把极速设为 31.5 m/s，所以游戏仪表会显示 113 km/h。
- [花田和湿地](src/environment.js) 用实例化网格绘制花海，镜像相机计算倒影。[骑手](src/rider.js) 的围巾随速度变形，车轮按行驶距离滚动。
- [游戏循环](src/game.js) 处理输入、镜头、核心判定与结算。[声音](src/audio.js) 由浏览器本地合成。打包后的 HTML 包含运行所需代码，不需要再下载模型或贴图。

## 本地运行

从仓库根目录启动静态服务器，在浏览器打开 <http://127.0.0.1:8080/>。

```sh
python3 -m http.server 8080 --bind 127.0.0.1
```

要改源码，安装 Node.js 后在根目录执行以下命令。最后一步会重建 `index.html`，运行车辆模拟测试、场景构建测试和静态检查。

```sh
npm ci
npm run check
```

依赖 Three.js 和 esbuild 的许可见 [第三方许可](THIRD_PARTY_LICENSES.md)。
