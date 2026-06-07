# 噗叽捏捏 SoulSqueeze 🫧

> 一颗能被你捏出表情的「情绪解压球」——把今天的情绪揉进一团软乎乎的陶土，越捏越萌，最后长成只属于今天的你的 Q 版小生物。

东南大学 IF land hackathon 作品 · 团队「噗叽 π 队」。**纯前端、无后端、零安装依赖**，起个本地服务器打开就能玩。

## ✨ 能做什么
- **捏 Squish（核心）**：鼠标 / 触屏 / 摄像头双手手势实时形变——凹陷拉伸 + 爆浆粒子 + 果冻回弹「Duang」+ 音效。
- **蜕变 Evolve**：越捏越成形，一团球渐渐长出眼睛 / 耳朵 / 腮红 / 星光；成形度 = 可见进度；**无固定模板 = 无失败态**。
- **基底形状**：球 / 方块 / 蛋 / 饼 + 🐰兔 / 🐱猫 / 🐻熊 / 🐸蛙 Q 版预设。
- **工具盘**：戳 / 拉 / 刻刀 / 磨圆 / 画笔（给它上色）。
- **摄像头手势**：捏合塑形 · ✌️ 剪刀手旋转 · 🖐 张掌打开工具盘「看着选」。
- **AI 设定集**：读「你**怎么**捏」生成名字 + 成分表 + 治愈评语；一键导出含**当前形象**的竖版**分享卡**。
- **3D 打印**：导出 STL，把今天的情绪打印成实物摆件。
- **社区「噗叽 Party」**：看别人捏的、点赞、评论。

## 🚀 本地快速启动
需要本机有 **Python 3**（用来起本地静态服务器；摄像头手势必须经 `localhost` 安全上下文，不能直接双击 html）。

**Windows（PowerShell）：**
```powershell
./start.ps1
```

**macOS / Linux：**
```bash
chmod +x start.sh   # 首次
./start.sh
```

脚本会起服务器并自动打开 <http://localhost:8000/index.html>。
手动等价命令：`cd soulsqueeze && python -m http.server 8000`

## 🎨 设计语言
治愈系「暖纸 + 陶土」Claymorphism（**非**科幻霓虹）：奶油暖纸底、陶土暖橘主色、暖棕柔投影取代发光、圆体字。详见 [`soulsqueeze/README.md`](soulsqueeze/README.md) 与 `docs/`。

## 🛠 技术栈
纯静态、无构建：three.js (r128, CDN) + MediaPipe Hands（手势）+ 原生 Canvas / SVG / WebAudio。
