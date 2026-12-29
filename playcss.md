# play.css 接口清单（待实现）

## 布局层
| 选择器 | 关键属性 | 说明 |
|---|---|---|
| `#map` | `position: relative; background-image: url(...);` | 尺寸由 on_init 内联设置（map_width × map_height） |
| `#pieces` | `position: absolute; inset: 0; pointer-events: none;` | 算子层，子元素 `pointer-events: auto` |
| `#movetargets` `#combathexes` `#overflow` | `position: absolute; inset: 0; z-index: 0; pointer-events: none;` | 边线层（被算子遮盖） |
| `#movetargets_click` `#combathexes_click` | `position: absolute; inset: 0; z-index: 60;` | 透明点击层（位于算子之上） |
| `#focus` | `position: absolute; z-index: 100; background: rgba(0,0,0,0.75); border-radius: 8px;` | 展开堆叠黑框 |

## 算子
```css
.piece {
  position: absolute;
  width: 80px;
  height: 80px;
  border-style: solid;
  border-width: 6px 5px 6px 5px;  /* 上 右 下 左 —— 与 BEVEL_* 同步 */
  box-sizing: content-box;
  background-repeat: no-repeat;
  background-position: 0 0;
  background-size: 80px 80px;
  cursor: pointer;
}
.piece.selectable { outline: 2px solid #0f0; outline-offset: -2px; }
.piece.selected   { outline: 2px solid #0ff; outline-offset: -2px; }
.piece.moving     { transform: rotate(3deg); }
.piece.hex_marker { pointer-events: none; }  /* 标记不接收事件（除空袭标记） */
body.pieces_hidden .piece { background-image: none !important; }

/* bevel 色（按国家代码） */
.bevel_ge { border-color: #3a3f4a #1a1d24 #1a1d24 #3a3f4a; }
.bevel_it { ... }
.bevel_ru { ... }
/* … 其余国家同款 */