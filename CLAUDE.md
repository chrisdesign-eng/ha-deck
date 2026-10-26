# 寓控中枢

Home Assistant 全屋控制面板。服务端在仓库根目录（`server.js`、`lib/`），面板源码在 `web/src/`。改完面板运行 `python3 web/build.py`，它会重新生成 `public/index.html` 和 `standalone/ha-deck.html`，不要直接改这两个文件。测试：`npm test`、`npm run test:e2e`。

## UI/UX skills

Taste, a11y, bans, voice, and icon library for this project live in `.ux-profile.md`.
Run `setup-ui-ux-skills` again only to change those defaults.
Before UI or microcopy work, read `.ux-profile.md`, then the matching domain skill (page-patterns, viewports, forms, surfaces, loaders, empty-states, copy, motion).
Before creating a new page, read `page-patterns` and name the pattern. Do not write page markup until the pattern is named.
Layouts must pass `viewports` at 375px and 1280px.
Before finishing UI, run `ux-audit`.

## taste-skill

`.claude/skills/taste-skill`（技能名 `design-taste-frontend`，来自 Leonxlnx/taste-skill，MIT）提供设计方向和真实浏览器检查。面板属于它说的 app screen，用 `references/app-screens.md` 那一套。它和 `.ux-profile.md` 冲突时，以 `.ux-profile.md` 为准。它的工作文件写在 `.taste-skill/`，不提交。
