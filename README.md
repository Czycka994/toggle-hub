# Toggle Hub

统一的应用窗口切换扩展。应用本身是 `app-profiles` 里的数据条目，新增软件只需在设置里加一条，不需要改代码。

## 添加应用

1. 打开扩展设置（顶栏图标菜单 → 设置，或 `gnome-extensions prefs toggle-hub@local`）。
2. 在“应用”组右上角点 `+`。
3. 至少填写一组匹配条件和启动方式：
   - 桌面应用 ID：推荐先填，例如 `com.qq.QQ.desktop`。它同时用于窗口匹配和启动回退。
   - 或 WM_CLASS / 窗口标题。
4. 设置快捷键，例如 `<Super><Alt>q`。

## 配置字段

| 字段 | 说明 |
| --- | --- |
| 名称 | 顶栏菜单显示名 |
| ID | 唯一标识，用于钩子脚本名、D-Bus 调用；只允许小写字母、数字、`_`、`-` |
| 桌面应用 ID | desktop 文件 ID，可多个；用于 `Shell.AppSystem` 匹配和 `gtk-launch` 启动 |
| WM_CLASS / 实例 | 窗口的 WM_CLASS / instance，可多个 |
| 窗口标题 | 窗口标题，可多个 |
| GTK 应用 ID | Wayland 下部分应用的 GTK application id |
| 沙箱应用 ID | Flatpak 等沙箱应用的 ID |
| 匹配方式 | 精确或包含；大小写不敏感 |
| 隐藏方式 | `隐藏` = 最小化并移出任务栏；`仅最小化`；`关闭窗口` |
| 启动命令 | 留空时用 `gtk-launch <桌面应用 ID>`；填写后直接执行该命令 |
| 启用 | 关闭后不绑定快捷键、不响应 D-Bus；配置保留，可在设置里重新启用 |
| 无窗口时启动 | 没有窗口时启动应用 |
| 无窗口但进程存在时重启 | 托盘应用适用：先退出再启动 |
| 显示时移到当前工作区 | 把窗口带到当前工作区 |
| 排除临时窗口 | 不把对话框等临时窗口当作主窗口 |
| 启用脚本钩子 | 允许执行 `<ID>.sh` |
| 快捷键 | 每条应用自动分配一个内部槽位，共 16 个 |

匹配字段之间是 **OR** 关系：任意一个字段命中即认为窗口属于该应用。一个字段内填多个值时也是 OR。

## 快捷键

扩展为每个应用分配 `shortcut-slot-0` … `shortcut-slot-15` 中的一个。快捷键保存在对应的 GSettings 键里，设置界面会自动处理槽位分配。删除应用时会清空它的快捷键。

设置里可以直接输入快捷键，也可以点右侧的键盘按钮，然后按下组合键录制；这样不需要知道功能键的名称。

## Alt+Tab

通过快捷键显示的窗口会从 Alt+Tab 的窗口切换列表中过滤掉，但任务栏、Dash 和概览保持正常。实现方式是标记窗口并 hook `WindowSwitcherPopup._getWindowList`，不修改 `skip_taskbar`；这个 hook 依赖 GNOME Shell 版本。停用扩展或删除应用时会清除标记。

## 顶栏菜单

菜单按应用列出窗口状态，点击即可显示/隐藏；只显示已启用的应用。

## 启用与停用

在设置页每个应用的标题右侧有开关。停用后配置仍然保留，但快捷键会解除、顶栏菜单不再显示该应用，已经隐藏的窗口会被恢复；重新启用即可恢复。

## 脚本钩子

脚本放在：

```
$XDG_CONFIG_HOME/toggle-hub/hooks/<应用 ID>.sh
```

必须可执行。调用方式：

```
<script> <event> <app-id>
```

stdin 会收到 JSON 上下文，stdout 可返回 JSON：

```bash
#!/bin/bash
event="$1"
app="$2"
payload="$(cat)"

case "$event" in
  show-fallback)
    # 自定义恢复/启动逻辑；如果已经处理，返回 handled
    echo '{"handled": true}'
    ;;
  before-hide|after-show)
    echo '{}'
    ;;
esac
```

事件：

- `before-hide`：即将隐藏窗口时触发，上下文里有窗口列表。
- `after-show`：窗口显示后触发。
- `show-fallback`：没有找到窗口时触发（在启动回退之前）；返回 `{"handled": true}` 可阻止默认启动。

钩子异步执行，默认超时 3000 ms。设置里可以全局关闭钩子，也可以对单个应用关闭。

> 修改应用 ID 后，记得把对应的钩子脚本改成新名字。

## 控制 D-Bus（调试）

在设置中打开“启用控制 D-Bus”后：

```
总线名: org.gnome.Shell.ToggleHub
对象路径: /org/gnome/shell/extensions/ToggleHub
接口: org.gnome.Shell.ToggleHub
方法: Toggle(app) / Show(app) / Hide(app) / Status() / List()
```

例如：

```bash
gdbus call --session --dest org.gnome.Shell.ToggleHub \
  --object-path /org/gnome/shell/extensions/ToggleHub \
  --method org.gnome.Shell.ToggleHub.Toggle qq
```

## 存储

- 应用配置：`org.gnome.shell.extensions.toggle-hub app-profiles`（JSON 数组）
- 快捷键：`shortcut-slot-0` … `shortcut-slot-15`
- 通用开关：`show-indicator`、`restore-on-disable`、`debug-dbus`、`hooks-enabled`、`hook-timeout-ms`

最多 16 个应用。更复杂的应用特有逻辑用钩子脚本实现，核心代码保持通用。
