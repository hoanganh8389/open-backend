---
silk: bizcity_silk_thread@1
id: platform.i18n-locale-invariants
title: Two languages, one set of business facts
intent: Switch an app between Vietnamese and English without changing any stored data, money, permission or audit record.
keywords: [i18n, ngôn ngữ, đổi ngôn ngữ, dịch, tiếng Anh, locale, language, translation, vietnamese, english, đa ngôn ngữ, defineMessages, useT, parseNum, number format]
version: 0.2.0
language: en
repo: hoanganh8389/open-silk
commit: 0b72d02b2444c400feacfc92034d9aa3d988fb7c
updated: 2026-12-28
origin: retrospective
spec: mixed
implementation: partial
verification: reported
acceptance: not-recorded
sharing: repo
contributors: [Johnny Chu - Chu Hoàng Anh]
---

<!-- [2026-12-14 08:44 PM Johnny Chu - Chu Hoàng Anh] KHUNG-I18N-4 — Silk for i18n; every reference resolves at the pinned commit -->

# Silk — Two languages, one set of business facts

## Intent

One app, two languages on screen, one set of records. The engine lives in the core; an app adds only its own words. Out of scope: translating customer data, more than two languages, currencies.

## Current rules

| ID | Rule | Loại | Source |
|---|---|---|---|
| R01 | Vietnamese is the source and is required. A translation with an unknown key or different parameters is refused when it is declared | invariant | `packages/platform/src/core/i18n.ts#defineMessages` · `packages/platform/test/i18n.test.mjs` |
| R02 | Missing translation falls back to Vietnamese, then to the key itself; the screen is never blank | invariant | `packages/platform/src/core/i18n.ts` · `packages/web-shell/src/i18n-core.ts#makeT` |
| R03 | No provider, or a failed catalog call, means Vietnamese | invariant | `packages/web-shell/src/i18n.tsx#I18nProvider` · `packages/web-shell/test/i18n-shell.test.mjs` |
| R04 | Language is resolved in this order: requested, person, workspace, browser, Vietnamese | policy | `packages/platform/src/core/i18n.ts#resolveLocale` |
| R05 | Server decimal formatting works on text, not floating point, so large amounts keep every digit | invariant | `packages/platform/src/core/i18n.ts#formatDecimal` |
| R06 | Number inputs show and read the number format of the screen language: Vietnamese `1.234,5`, English `1,234.5`. With no provider and no `format`, Vietnamese. What is read back is the number that was shown, in both languages | policy | `packages/web-shell/src/format.ts#parseNum` · `packages/web-shell/src/format.ts#intlLocale` · `packages/web-shell/src/i18n.tsx#useFormat` · `packages/web-shell/src/form-kit.tsx#NumInput` · `packages/web-shell/test/i18n-invariants.test.mjs` |
| R07 | Changing language changes only the setting `bizcity.ui.locale` | policy | `packages/platform/src/core/i18n.ts#LOCALE_KEY` |

## Warnings

<!-- [2026-12-28 11:47 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — R06 theo parseNum hiện tại (VFER-013, VFER-017; Q-I18N-3 số theo ngôn ngữ, Q-I18N-2 ngày dd/MM/yyyy) -->
- A number read without the screen format (`parseNum(text)` with no `format`, `Number()`, `toLocaleString`) reads Vietnamese: on an English screen `1,234` becomes 1.234. Pass the format of the screen (`useFormat()`) to every read and every display.
- A condition on displayed text (`state === 'Đang áp dụng'`) breaks the moment that text is translated. Replace it with a code first, and keep reading values already stored.
- Help keys derived from a dialog title change with the language.

## Tests

At the pinned commit: `packages/platform/test/i18n.test.mjs`, `packages/web-shell/test/i18n-shell.test.mjs`, `packages/web-shell/test/i18n-invariants.test.mjs` (the same data in both languages: codes, document numbers, amounts and names stay the same; number inputs read back what they show, R06).

The status fields are not raised by this revision.

## Unresolved

- Ledger postings are owned by open-ketoan; nobody has compared them under two languages yet.

## Reuse

Declare a message catalog and call `t()`. Do not copy the engine, the resolver or the formatters.

## Sources

`CHANGELOG.md` (KHUNG-I18N-1, KHUNG-I18N-2, KHUNG-I18N-3, VFER-013, VFER-017) · `packages/platform/src/core/i18n.ts` · `packages/web-shell/src/i18n.tsx`
