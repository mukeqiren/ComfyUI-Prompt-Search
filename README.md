# 提示词2.0

ComfyUI 纯前端扩展：给「输入提示词」（`PrimitiveStringMultiline`）、「CLIP文本编码 / 提示词」（`CLIPTextEncode`）与 Comfyroll「文本」（`CR Text`，来自 `ComfyUI_Comfyroll_CustomNodes`）节点加查找、定位、上一个/下一个、单处替换与全部替换。

## 演示

<img src="assets/demo.gif" width="880" alt="提示词查找替换演示">

在提示词里搜「蓝色」，右上角显示命中的 2 / 3，用 ↑ ↓ 在命中项之间跳转，点「替换」改当前一处、点「全部替换」一次改完。下面这段是实际使用录屏（20 秒，[高清 mp4](assets/demo.mp4)）。

## 安装

**方式一：git clone（推荐，方便更新）**

```bash
cd ComfyUI/custom_nodes
git clone https://github.com/mukeqiren/ComfyUI-Prompt-Search.git
```

**方式二：手动下载**

把整个文件夹放进 `ComfyUI/custom_nodes/`，重启 ComfyUI，浏览器 `Ctrl+F5` 强制刷新。无额外依赖，不注册后端节点。

> 文件夹名随意，改成 `ComfyUI-Prompt-2.0` 也能用——ComfyUI 按目录扫描，不看名字。

## 使用

打开带「输入提示词」（`PrimitiveStringMultiline`）、「CLIP文本编码 / 提示词」（`CLIPTextEncode`，带 `clip` 输入与 `条件` 输出）或 Comfyroll「文本」（`CR Text`，带 `text` 输入与 `text` / `show_help` 输出）的工作流，节点里的文本域上方会出现查找替换栏：

```
[ 查找… ]  2/5  [▲ 上一个] [▼ 下一个] │ [替换为…] [替换] [全部替换] [▲]
```

- **全程键盘操作**：在提示词文本域里按 `Alt+Q`（或 `Ctrl+F` / `F3`）直接展开并聚焦查找框；`Esc` 收起并把焦点还给文本域。`Alt+Q` 最稳，不占用浏览器原生快捷键。
- 输入查找词：**实时查找**，每打一个字就统计命中数、自动定位到第 1 个匹配并滚动到可见行，不用按 Enter 确认；所有命中词直接着色（蓝色＝其他命中，橙色＋亮边框＝当前命中），不改动文本，焦点留在查找框可连续输入。
- 工具栏内（查找框、替换框均可）统一快捷键：

| 快捷键 | 作用 |
|---|---|
| `↑` / `↓` | 上一个 / 下一个匹配（单行输入框上下键原生无作用，零冲突；`←` `→` 留给光标移动） |
| `Enter` / `Shift+Enter` | 下一个 / 上一个匹配 |
| `Tab` | 查找框 ↔ 替换框一步直达 |
| `Alt+Enter` | 替换当前这一处，并自动定位到下一处 |
| `Ctrl+Enter` | 全部替换 |
| `Ctrl+F` / `Alt+Q` | 聚焦查找框并全选 |
| `F3` / `Shift+F3` | 下一个 / 上一个匹配（栏已收起时先展开） |
| `Esc` | 收起工具栏，焦点回提示词正文 |

- 收起/展开都在**右侧同一位置**：展开态点右侧 `▲` 收起，收起后同位置变成 `▼` 展开（旁边显示「查找替换」）；也可按 `Esc` 收起。状态记在本地，刷新后保留。

## 安全性

- 只匹配 `PrimitiveStringMultiline`、`CLIPTextEncode` 与 `CR Text`，不影响其他节点与原有插件。
- 工具栏用 `serialize:false` 的 DOM widget 注入，不写入工作流 JSON，不改 `widgets_values`，不影响连线和出图。
- 替换通过核心 textarea widget 的 `setValue` + `input`/`change` 事件写回，与 ComfyUI 状态和工作流保存同步。

## 许可证

[MIT](LICENSE) © 2026 Mukeqiren。免费使用、修改、商用，保留版权声明即可。
