# Design System

UI styling uses plain CSS custom properties defined in `Frontend/src/styles/tokens.scss`, global 1px borders, flat surfaces (`box-shadow: none !important; text-shadow: none !important`), and system fonts without decorative icons or emojis.

## Color Tokens
### Light Mode (`:root`)
| Token | Hex | Usage |
|---|---|---|
| `--bg` | `#f7f6f2` | Page background |
| `--surface` | `#ffffff` | Cards, tables, panels |
| `--border` | `#e3e1d9` | 1px borders and dividers |
| `--text` | `#1d1d1b` | Primary text |
| `--text-muted` | `#6a6962` | Secondary labels and metadata |
| `--accent` | `#2f6f5e` | Primary actions and active indicators |
| `--accent-contrast` | `#ffffff` | Text on accent surfaces |
| `--danger` | `#b3261e` | Destructive actions and error states |

### Dark Mode (`@media (prefers-color-scheme: dark)`)
| Token | Hex | Usage |
|---|---|---|
| `--bg` | `#141413` | Page background |
| `--surface` | `#1b1b19` | Cards, tables, panels |
| `--border` | `#2d2d2a` | 1px borders and dividers |
| `--text` | `#ecebe5` | Primary text |
| `--text-muted` | `#9b9a91` | Secondary labels and metadata |
| `--accent` | `#6bb89f` | Primary actions |
| `--accent-contrast` | `#10201a` | Text on accent surfaces |
| `--danger` | `#e57368` | Destructive actions and error states |

### Mood Indicator Colors (`MoodBadge`)
| Token | Hex |
|---|---|
| `--mood-happy` | `#c58b1f` |
| `--mood-sad` | `#3f6fa6` |
| `--mood-angry` | `#b24a3a` |
| `--mood-chill` | `#8a8982` |
| `--mood-uplifting` | `#7a62a8` |

## Typography, Spacing, and Radii
- **Font Family**: `system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif`
- **Font Sizes**: `--font-xs: 13px`, `--font-sm: 14px`, `--font-base: 16px`, `--font-lg: 20px`, `--font-xl: 28px`
- **Font Weights**: `--weight-regular: 400`, `--weight-medium: 500`
- **Radius**: `--radius: 6px`
- **Spacing Scale**: `--space-1: 4px`, `--space-2: 8px`, `--space-3: 12px`, `--space-4: 16px`, `--space-5: 24px`, `--space-6: 32px`
