---
name: gridlite-styling
description: "GridLite styling: row height, column spacing, toolbar layouts, custom CSS classes, theming. Use when customising GridLite appearance."
user-invocable: true
---

# GridLite Styling

## Import Base Styles

```svelte
<script>
  import '@shotleybuilder/svelte-gridlite-kit/styles';
</script>
```

Or import directly:

```typescript
import '@shotleybuilder/svelte-gridlite-kit/styles/gridlite.css';
```

## Row Height

```svelte
<GridLite rowHeight="medium" />
```

| Value | Vertical Padding |
|---|---|
| `'short'` | 4px |
| `'medium'` | 8px (default) |
| `'tall'` | 12px |
| `'extra_tall'` | 16px |

## Column Spacing

```svelte
<GridLite columnSpacing="normal" />
```

| Value | Horizontal Padding |
|---|---|
| `'narrow'` | 6px |
| `'normal'` | 12px (default) |
| `'wide'` | 20px |

## Toolbar Layout

```svelte
<GridLite toolbarLayout="airtable" />
```

| Layout | Description |
|---|---|
| `'airtable'` | Right-aligned: Columns, Filter, Group, Sort, View, Search (default) |
| `'excel'` | Two rows: data controls top, view controls bottom |
| `'shadcn'` | Search left, data controls middle, view controls right |
| `'aggrid'` | Search bar on top; the table on the left; a sidebar on the right with the column list and an always-open filter panel (fixed in 0.12, issue #1) |

All layouts support the `toolbarStart` and `toolbarEnd` snippets for injecting custom buttons. See the [Props API](/props-api) or [Recipes](/recipes) skills for usage.

## Custom CSS Classes

Override any element's class:

```svelte
<GridLite
  classNames={{
    container: 'my-grid',
    table: 'my-table',
    thead: 'my-header',
    tbody: 'my-body',
    tr: 'my-row',
    th: 'my-header-cell',
    td: 'my-cell',
    pagination: 'my-pagination'
  }}
/>
```

## CSS Class Reference

Key classes for custom styling:

```css
/* Container */
.gridlite-container { }

/* Table */
.gridlite-table { }
.gridlite-thead { }
.gridlite-th { }
.gridlite-td { }
.gridlite-tr { }

/* Toolbar */
.gridlite-toolbar { }
.gridlite-search { }
.gridlite-view-controls { }
.gridlite-view-control-btn { }

/* Grouped view */
.gridlite-group-row { }
.gridlite-group-header { }
.gridlite-group-chevron { }
.gridlite-group-count { }
.gridlite-group-agg { }

/* Pagination */
.gridlite-pagination { }

/* Column picker */
.gridlite-column-picker { }

/* States */
.gridlite-empty { }
.gridlite-loading { }
```

## Theming (since 0.12)

Every colour in GridLite (the stylesheet and every component) reads a `--gl-*` custom property. The light palette is the `var()` fallback, so with nothing set the grid looks as before.

### Built-in dark palette (opt-in)

```svelte
<GridLite {adapter} theme="dark" />
```

Or put the class or attribute on the grid or any ancestor, e.g. the element your app toggles for dark mode:

```html
<html class="gridlite-dark">            <!-- or data-gridlite-theme="dark" -->
```

`theme="light"` / `.gridlite-light` forces the light palette inside a dark ancestor. GridLite never reads `prefers-color-scheme`: a light-only app stays light on a dark-mode OS.

### Map to your design tokens

Set the variables on any ancestor; they inherit:

```css
:root {
  --gl-bg: var(--app-surface);
  --gl-text: var(--app-text);
  --gl-border: var(--app-border);
  --gl-accent: var(--app-primary);
}
html.dark {
  --gl-bg: var(--app-surface-dark);
  /* … */
}
```

### Tokens

| Token | Light default | Used for |
|---|---|---|
| `--gl-bg` | `#fff` | Rows, inputs, menus, popovers |
| `--gl-bg-subtle` | `#f8f9fa` | Header cells, group rows, panels |
| `--gl-bg-muted` | `#f1f3f5` | Hover |
| `--gl-bg-emphasis` | `#e9ecef` | Pressed / active backgrounds |
| `--gl-text` | `#1a1a1a` | Body text |
| `--gl-text-secondary` | `#495057` | Labels, buttons |
| `--gl-text-muted` | `#6b7280` | Hints, counts, captions |
| `--gl-text-subtle` | `#9ca3af` | Placeholders, icons |
| `--gl-border` | `#dee2e6` | Cell and panel borders |
| `--gl-border-strong` | `#d1d5db` | Input and button borders |
| `--gl-accent` | `#4c6ef5` | Focus, selected, active, primary buttons |
| `--gl-accent-hover` | `#3b5bdb` | Accent hover / pressed |
| `--gl-accent-soft` | `#edf2ff` | Selected / active backgrounds |
| `--gl-accent-border` | `#bac8ff` | Borders of accent-tinted elements |
| `--gl-on-accent` | `#fff` | Text on accent or danger backgrounds |
| `--gl-focus-ring` | `rgba(76, 110, 245, 0.25)` | Focus rings |
| `--gl-danger` / `-soft` / `-border` | `#dc2626` / `#fee2e2` / `#ffc9c9` | Errors, remove buttons |
| `--gl-success` / `-soft` | `#059669` / `#d1fae5` | Positive states |
| `--gl-warning` / `-soft` | `#f59e0b` / `#fef3c7` | Warnings |
| `--gl-highlight` | `#fef08a` | Fuzzy-match highlight |

Record panel (`rowDetailMode: 'panel'`, since 0.13):

| Token | Default | Used for |
|---|---|---|
| `--gl-row-open-bg` | `var(--gl-accent-soft)` | The open row's background |
| `--gl-panel-width` | `40%` | Panel width beside the grid |
| `--gl-panel-top` | `0px` | Sticky offset, e.g. a sticky app header's height |

Infinite scroll (`pagination: 'scroll'`, since 1.1):

| Token | Default | Used for |
|---|---|---|
| `--gl-scroll-height` | `70vh` | Height of the grid's scrolling viewport |

In scroll mode, rows are one line high: cell content is wrapped in `.gridlite-cell-clip`, and rows not yet loaded are `tr.gridlite-placeholder` (`--gl-bg-muted` bars).

The panel stacks under the grid when the grid is narrower than 640px. That breakpoint is fixed, because a container query can't read a custom property.

Before 0.12 the components used several different blues and indigos for the accent; they are now all `--gl-accent`.

## Custom Overrides

Class-level overrides still work for anything beyond colour:

```css
.my-grid .gridlite-th { font-weight: 600; text-transform: uppercase; }
```
