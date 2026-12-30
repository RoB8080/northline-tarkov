# 地图浮窗基座

`OverlayLayoutManager` 的根元素是定位视口。把窗口 ID 和初始位置写在调用方的 defaults 中，按对象的键顺序定义同侧排列顺序。持久化键由调用方提供。拖动只修改在屏幕上的预览，放手才保存新的停靠侧和位置。窗口缩小时只调整显示坐标，放大后仍可回到原位置。

- `OverlayDockRail` 管理左右两列。每个 `OverlayWindow` 保持一个固定的 portal 容器，移动容器时不会重建内部组件或标点编辑器。
- `OverlayWindow` 的 children 是手柄与窗口操作之间的横排内容。extra 在下方展开。传入 close 后显示关闭键，onFold 可用于收起所属抽屉。点击或键盘聚焦会提升整组层级。
- 抽屉元素用 `data-drawer` 指向所属窗口 ID，和管理器根元素共享定位坐标系。用 `exclusive` 在业务状态中选择唯一激活项。不同 React 根的标点编辑器由地图层转发开关事件。
- `placeCard` 接收视口内的像素坐标，避开两组浮窗、抽屉和角落卡片。上下文浮卡应直接放在视口下，可监听 `overlaylayout` 重新定位。
- `resetLayout(storageKey)` 同时重置存储与已挂载的布局。H 临时隐藏控件，文本输入、组合输入和对话框不触发。

## 接入独立常驻窗口

在地图调用侧的 defaults 中增加一项，例如 `performance: {side:'float',x:260,y:80,folded:false}`。在同一管理器下按权限和可见性条件渲染 `<OverlayWindow id="performance" label={title} close={hide} extra={metrics}>{summary}</OverlayWindow>`。窗口内容自行管理采样周期和复制行为，无需另设拖拽监听、全局层级或定位样式。普通工具按钮应放入现有组内，避免形成零散窗口。

运行 `node --test tests/overlay-kit.mjs` 检查布局计算、互斥、恢复、缩放和快捷键保护。
