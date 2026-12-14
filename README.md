# 霓虹追风 · Neon Wind Ride

**[▶ 在浏览器里骑一局](https://wuweire.github.io/neon-wind-ride/)**　·　[下载单文件游戏](https://raw.githubusercontent.com/WuweiRE/neon-wind-ride/main/index.html)

别人骑车穿过向日葵花田。我这辆车后面多了个外卖箱，订单写着「把落日送到城里」。

这是一款单人 WebGL 骑行小游戏。沿着霓虹高架骑完约 1.1 公里，穿过 9 个金色光圈，在 100 秒内到达终点。想拿 S，就要集齐全部核心，58 秒内送达。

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
