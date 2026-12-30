# 地图工具栏布局

地图选择、任务、图层、标点和视图共用一个 OverlayWindow。手柄可拖到任一侧，也可用方向键贴边。布局只保存工具栏位置，读取旧配置时仅沿用工具栏坐标。设置页调用 resetLayout 恢复默认位置。H 临时隐藏地图控件，编辑文字时忽略。

地图选择使用独立的 `data-dropdown` 列表，以自身按钮为锚点。方向键、Home 和 End 移动焦点，Enter 选中，Escape 收起并返回按钮。展开列表时保留已打开的抽屉，空间不足时两者分别滚动。

工具栏下方的互斥抽屉标记为 data-drawer。dockSlots 以整条工具栏为锚点，菜单向下展开并对齐所在侧。近景楼层条使用 data-strip，保持在该侧视口边缘。空间不足时两者分别滚动，保留底部状态栏。placeCard 避开可见控件。

运行 `node --test tests/overlay-kit.mjs` 检查布局行为。
