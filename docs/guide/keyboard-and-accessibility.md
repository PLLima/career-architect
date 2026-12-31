# Keyboard, Accessibility and Window Sizes

The app follows [WCAG 2.1 AA](https://www.w3.org/TR/WCAG21/) and works without a mouse.

## Keyboard shortcuts

| Keys | Action |
| :--- | :--- |
| `Alt`+`1` … `Alt`+`6` | Open Main Menu, Document Studio, Career Database, Career Intake, Applications or Job Digest |
| `/` | Go to the search box of the open view |
| `?` | List every shortcut (also in the header) |
| `←` `→` `Home` `End` | Move between tabs, or between the pages of an enlarged document |
| `Page Down` `Page Up` | In an enlarged document: move the page, and turn it at its end |
| `+` `-` `0` | In an enlarged document: zoom in, zoom out, and go back to 100% |
| `Ctrl`+`Enter` | Send notes, generate, or recompile the LaTeX |
| `Ctrl`+`Z` | Undo in any text field |
| `Ctrl`+`Shift`+`Z` or `Ctrl`+`Y` | Redo |
| `Ctrl`+`B`, `Ctrl`+`I` | Bold or italic in a formatted field |
| `Ctrl`+`V` | Attach a copied image or file |
| `Esc` | Close the topmost dialog or list |

- On macOS, use `Cmd` in place of `Ctrl`, and `Option` in place of `Alt`.
- `/` and `?` can be turned off in the list of shortcuts, for example if you use speech input.
- **Undo** also takes back what the app wrote into a field, such as a completed link.

## Accessibility

- **Focus:** there is one visible focus ring and a "Skip to main content" button. A dialog keeps the keyboard inside, and gives it back when it closes.
- **Color:** text has a contrast of at least 4.5:1 and the border of a field 3:1, in the light and in the dark theme. Both follow your system.
- **Meaning:** a color always says the same, and never alone, as a word and an icon stand next to it. Orange waits for you, blue is under way or waits for somebody else, green went well, and red did not.
- **Motion:** the setting of your system for less motion is respected.
- **Screen readers:** every control has a name, and progress and messages are announced.

[axe-core](https://github.com/dequelabs/axe-core) checks every view, section and form with each change of the code. What only a person can judge is in the [app tests](../app-tests.md).

## Window sizes

Every view fits a window from 480 × 480 pixels, or 320 pixels wide when you zoom in, to a very large one.

- In a narrow window, the labels of the header become icons, and the sections of the Career Database fold into a menu.
- In a wide one, the Studio can show the LaTeX beside the PDF, one page at a time. **Editor only** and **Preview only** show every page.
