# Prompt 07: design consistency, change list (4 Dec 2026)

Generated from the edit logs. Line numbers are as at the time of the edit. No colour value, `app/globals.css`, logo or icon changed; only existing tokens at different opacities, existing radius steps and existing text sizes are used.

## 1. Contrast (WCAG AA, 4.5:1 for small text)

Measured with the real tokens: ink `#16163a`; backgrounds cream `#fcf9db` (page), paper `#fffdf0`, white (cards) and the light tints panels use (up to 15% orange on cream, 6% indigo on white, 5% ink on cream). The worst case is the one that counts.

| Before | After | Worst case before | Worst case after |
|---|---|---|---|
| ink 20% to 55% | ink 70% | 1.5 to 3.7:1 | 6.0:1 |
| ink 60% | ink 65% | 4.35:1 on tints (4.53 on cream) | 5.09:1 |
| placeholder ink 50% | placeholder ink 65% | 3.3:1 | 5.1:1 |
| white 50% to 60% (footer, dark panels) | white 70% | 3.9 to 4.5:1 on plum/navy | 6.2:1 |

Unchanged on purpose: `disabled:` states (inactive controls are exempt), white 65% and above (at least 5.6:1 on plum), ink 65% and above. The progress-ring track (an SVG line, not text) now uses `stroke-ink/10` instead of a text colour. The unselected rating star is now an outline star (☆) at ink 70%, so selected and unselected stay distinct.

Every change (152):

- `app/admissions/page.tsx`: line 42 text-ink/45 → text-ink/70
- `app/admissions/status-table.tsx`: line 13 text-ink/55 → text-ink/70; line 19 text-ink/55 → text-ink/70
- `app/app/admin.tsx`: line 125 text-ink/60 → text-ink/65; line 153 text-ink/60 → text-ink/65; line 200 text-ink/60 → text-ink/65; line 250 text-ink/60 → text-ink/65; line 259 text-ink/60 → text-ink/65; line 260 text-ink/60 → text-ink/65; line 276 text-ink/60 → text-ink/65; line 431 text-ink/60 → text-ink/65; line 456 text-ink/60 → text-ink/65; line 462 text-ink/60 → text-ink/65
- `app/app/admissions-admin.tsx`: line 29 text-ink/60 → text-ink/65; line 91 text-ink/60 → text-ink/65; line 210 text-ink/60 → text-ink/65; line 211 text-ink/60 → text-ink/65
- `app/app/assistant.tsx`: line 52 text-ink/60 → text-ink/65; line 73 text-ink/45 → text-ink/70; line 84 text-ink/60 → text-ink/65; line 96 text-ink/60 → text-ink/65; line 104 text-ink/60 → text-ink/65; line 108 text-ink/60 → text-ink/65; line 125 placeholder:text-ink/50 → placeholder:text-ink/65; line 127 text-ink/55 → text-ink/70
- `app/app/capacity-admin.tsx`: line 43 text-ink/60 → text-ink/65; line 48 text-ink/55 → text-ink/70; line 49 text-ink/50 → text-ink/70; line 49 text-ink/55 → text-ink/70; line 51 text-ink/50 → text-ink/70; line 55 text-ink/60 → text-ink/65; line 71 text-ink/50 → text-ink/70
- `app/app/catalogue-admin.tsx`: line 73 text-ink/50 → text-ink/70; line 169 text-ink/50 → text-ink/70; line 170 text-ink/60 → text-ink/65; line 171 text-ink/60 → text-ink/65; line 172 text-ink/60 → text-ink/65
- `app/app/dash.tsx`: line 40 text-ink/60 → text-ink/65; line 76 text-ink/55 → text-ink/70; line 150 text-ink/55 → text-ink/70; line 185 text-ink/50 → text-ink/70
- `app/app/desk-admin.tsx`: line 28 text-ink/60 → text-ink/65; line 69 text-ink/60 → text-ink/65; line 77 text-ink/60 → text-ink/65
- `app/app/entry.tsx`: line 123 text-ink/60 → text-ink/65
- `app/app/institution-admin.tsx`: line 73 text-ink/60 → text-ink/65; line 75 text-ink/55 → text-ink/70; line 76 text-ink/50 → text-ink/70; line 99 text-ink/60 → text-ink/65; line 139 text-ink/60 → text-ink/65; line 141 text-ink/55 → text-ink/70; line 142 text-ink/55 → text-ink/70; line 143 text-ink/55 → text-ink/70; line 158 text-ink/55 → text-ink/70; line 180 text-ink/60 → text-ink/65; line 182 text-ink/40 → text-ink/70; line 196 text-ink/55 → text-ink/70; line 260 text-ink/60 → text-ink/65
- `app/app/instructor-profile.tsx`: line 58 text-ink/60 → text-ink/65; line 89 text-ink/60 → text-ink/65
- `app/app/instructor-records.tsx`: line 41 text-ink/60 → text-ink/65; line 42 text-ink/60 → text-ink/65; line 56 text-ink/60 → text-ink/65; line 158 text-ink/60 → text-ink/65; line 162 text-ink/60 → text-ink/65
- `app/app/monitoring-admin.tsx`: line 53 text-ink/60 → text-ink/65; line 164 text-ink/60 → text-ink/65; line 188 text-ink/60 → text-ink/65
- `app/app/ops-admin.tsx`: line 33 text-ink/60 → text-ink/65
- `app/app/owner.tsx`: line 188 text-ink/60 → text-ink/65
- `app/app/recruitment-admin.tsx`: line 178 text-ink/60 → text-ink/65; line 240 text-ink/60 → text-ink/65; line 276 text-ink/60 → text-ink/65; line 289 text-ink/60 → text-ink/65; line 322 text-ink/60 → text-ink/65; line 346 text-ink/60 → text-ink/65; line 355 text-ink/60 → text-ink/65; line 417 text-ink/60 → text-ink/65; line 418 text-ink/50 → text-ink/70; line 419 text-ink/60 → text-ink/65; line 421 text-ink/60 → text-ink/65; line 435 text-ink/60 → text-ink/65; line 460 text-ink/60 → text-ink/65; line 496 text-ink/60 → text-ink/65; line 497 text-ink/60 → text-ink/65; line 498 text-ink/60 → text-ink/65; line 499 text-ink/60 → text-ink/65; line 500 text-ink/60 → text-ink/65; line 503 text-ink/60 → text-ink/65; line 512 text-ink/60 → text-ink/65; line 513 text-ink/55 → text-ink/70; line 515 text-ink/60 → text-ink/65; line 516 text-ink/60 → text-ink/65; line 549 text-ink/55 → text-ink/70; line 554 text-ink/55 → text-ink/70; line 555 text-ink/50 → text-ink/70; line 602 text-ink/60 → text-ink/65; line 603 text-ink/60 → text-ink/65; line 605 text-ink/60 → text-ink/65; line 644 text-ink/50 → text-ink/70; line 647 text-ink/60 → text-ink/65; line 664 text-ink/55 → text-ink/70; line 703 text-ink/55 → text-ink/70; line 800 text-ink/60 → text-ink/65
- `app/app/shared.tsx`: line 24 text-ink/60 → text-ink/65; line 118 text-ink/60 → text-ink/65
- `app/app/shell.tsx`: line 95 text-ink/55 → text-ink/70; line 100 text-ink/60 → text-ink/65; line 147 text-ink/50 → text-ink/70; line 163 text-ink/55 → text-ink/70; line 199 text-ink/50 → text-ink/70
- `app/app/site-content-admin.tsx`: line 74 text-ink/60 → text-ink/65; line 78 text-ink/50 → text-ink/70; line 82 text-ink/50 → text-ink/70; line 132 text-ink/60 → text-ink/65; line 136 text-ink/45 → text-ink/70; line 136 text-ink/50 → text-ink/70
- `app/app/student.tsx`: line 68 text-ink/55 → text-ink/70; line 159 text-ink/60 → text-ink/65; line 441 text-ink/60 → text-ink/65; line 460 text-ink/20 → text-ink/70 (unselected rating star, now an outline star ☆ so selected and unselected stay distinct)
- `app/app/ui.tsx`: line 94 placeholder:text-ink/50 → placeholder:text-ink/65
- `app/app/weekly.tsx`: line 34 text-ink/55 → text-ink/70
- `app/assistant.tsx`: line 106 text-ink/60 → text-ink/65; line 115 text-ink/55 → text-ink/70
- `app/book-call.tsx`: line 89 text-ink/60 → text-ink/65
- `app/career/apply/apply-client.tsx`: line 34 text-ink/55 → text-ink/70; line 101 text-ink/60 → text-ink/65; line 102 text-ink/60 → text-ink/65; line 103 text-ink/60 → text-ink/65; line 182 text-ink/55 → text-ink/70; line 321 text-ink/60 → text-ink/65; line 325 text-ink/60 → text-ink/65; line 343 text-ink/60 → text-ink/65; line 344 text-ink/60 → text-ink/65; line 345 text-ink/60 → text-ink/65; line 346 text-ink/60 → text-ink/65; line 379 text-ink/55 → text-ink/70; line 393 text-ink/60 → text-ink/65; line 451 text-ink/55 → text-ink/70
- `app/career/careers-client.tsx`: line 43 text-ink/60 → text-ink/65
- `app/checkout/flow.tsx`: line 213 text-white/60 → text-white/70
- `app/faculty/faculty-list.tsx`: line 38 text-ink/60 → text-ink/65; line 39 text-ink/60 → text-ink/65; line 40 text-ink/60 → text-ink/65; line 41 text-ink/60 → text-ink/65
- `app/faculty/page.tsx`: line 34 text-ink/50 → text-ink/70
- `app/programmes/[slug]/page.tsx`: line 91 text-ink/60 → text-ink/65
- `app/programmes/catalogue.tsx`: line 26 text-ink/60 → text-ink/65
- `app/site-parts.tsx`: line 80 text-white/60 → text-white/70; line 94 text-white/55 → text-white/70; line 97 text-white/50 → text-white/70

## 2. Corner radius: one per element type

| Element | Radius | Class |
|---|---|---|
| Buttons (all, site and dashboards), segmented-control tracks | pill | `rounded-full` |
| Badges, chips, tags, counters, avatars, dots, progress bars | pill | `rounded-full` |
| Cards (top-level surfaces), dialogs, menus, toasts, media frames | 8 px | `rounded-lg` (phone bottom sheets: `rounded-t-lg`) |
| Inputs, selects, text areas | 8 px | `rounded-lg` |
| Panels inside a card (notices, list rows, fieldsets, tiles, chat bubbles, icon tiles, code boxes) | 6 px | `rounded-md` |

Removed everywhere: 4 px, 12 px, 16 px, 24 px, 28 px and 32 px radii, and the chat-bubble tails.

Every change (242):

- `app/app/admin-home.tsx`: line 95 rounded-2xl → rounded-md (panel); line 119 rounded-lg → rounded-full (button)
- `app/app/admin.tsx`: line 75 rounded-lg → rounded-full (button); line 75 rounded-md → rounded-full (button); line 152 rounded-lg → rounded-md (panel); line 199 rounded-lg → rounded-md (panel); line 226 rounded-lg → rounded-md (panel); line 278 rounded-lg → rounded-md (panel); line 308 rounded-lg → rounded-md (panel); line 309 rounded-lg → rounded-md (panel); line 328 rounded-2xl → rounded-md (panel); line 329 rounded-2xl → rounded-lg (card); line 386 rounded-lg → rounded-md (panel); line 438 rounded-lg → rounded-md (panel)
- `app/app/admissions-admin.tsx`: line 35 rounded-md → rounded-lg (input); line 69 rounded-md → rounded-lg (input); line 77 rounded-md → rounded-lg (input); line 78 rounded-md → rounded-lg (input); line 124 rounded-md → rounded-lg (input); line 176 rounded-md → rounded-lg (input); line 203 rounded-lg → rounded-md (panel); line 205 rounded-xl → rounded-md (panel)
- `app/app/assistant.tsx`: rounded-(br|tl)-md tail → removed (panel); line 47 rounded-xl → rounded-md (panel); line 51 rounded-xl → rounded-md (panel); line 58 rounded-2xl → rounded-lg (card); line 59 rounded-2xl → rounded-lg (card); line 60 rounded-2xl → rounded-lg (card); line 67 rounded-2xl → rounded-lg (card); line 72 rounded-xl → rounded-md (panel); line 78 rounded-2xl → rounded-lg (card); line 86 rounded-xl → rounded-md (panel); line 91 rounded-2xl → rounded-lg (card); line 94 rounded-2xl → rounded-md (panel); line 97 rounded-2xl → rounded-md (panel); line 100 rounded-2xl → rounded-md (panel); line 125 rounded-xl → rounded-lg (input)
- `app/app/calendar.tsx`: line 35 rounded-lg → rounded-md (panel); line 78 rounded-lg → rounded-full (button); line 80 rounded-lg → rounded-full (button); line 82 rounded-lg → rounded-md (panel); line 112 rounded-lg → rounded-full (button); line 113 rounded-md → rounded-full (button)
- `app/app/capacity-admin.tsx`: line 73 rounded-lg → rounded-md (panel)
- `app/app/catalogue-admin.tsx`: line 81 rounded-md → rounded-full (badge); line 83 rounded-md → rounded-full (badge); line 84 rounded-md → rounded-full (badge); line 106 rounded-lg → rounded-md (panel); line 125 rounded-xl → rounded-md (panel); line 163 rounded-2xl → rounded-lg (card); line 231 rounded-lg → rounded-md (panel)
- `app/app/confirm/page.tsx`: line 32 rounded-2xl → rounded-lg (card); line 37 rounded-xl → rounded-full (button)
- `app/app/dash.tsx`: line 34 rounded-xl → rounded-full (badge); line 50 rounded-2xl → rounded-lg (card); line 72 rounded-xl → rounded-md (panel); line 80 rounded-2xl → rounded-lg (card); line 106 rounded-2xl → rounded-lg (card); line 129 rounded-lg → rounded-full (button); line 146 rounded-lg → rounded-md (panel); line 155 rounded-xl → rounded-md (panel); line 181 rounded-lg → rounded-full (button); line 182 rounded-lg → rounded-full (button); line 190 rounded-lg → rounded-md (panel); line 203 rounded-xl → rounded-md (panel); line 204 rounded-md → rounded-full (badge)
- `app/app/desk-admin.tsx`: line 17 rounded-md → rounded-lg (input)
- `app/app/entry.tsx`: line 99 rounded-xl → rounded-md (panel); line 106 rounded-2xl → rounded-lg (card); line 112 rounded-2xl → rounded-lg (card); line 120 rounded-xl → rounded-full (button)
- `app/app/idle.tsx`: line 73 rounded-xl → rounded-lg (card); line 76 rounded-lg → rounded-full (button)
- `app/app/institution-admin.tsx`: line 35 rounded-lg → rounded-full (button); line 35 rounded-md → rounded-full (button); line 222 rounded → rounded-lg (input); line 223 rounded → rounded-lg (input); line 230 rounded → rounded-lg (input); line 231 rounded → rounded-lg (input)
- `app/app/instructor-profile.tsx`: line 59 rounded-lg → rounded-full (button); line 92 rounded-xl → rounded-md (panel); line 105 rounded-2xl → rounded-lg (card); line 107 rounded-lg → rounded-full (button)
- `app/app/instructor-records.tsx`: line 25 rounded-xl → rounded-lg (card); line 51 rounded-lg → rounded-md (panel); line 89 rounded-lg → rounded-md (panel); line 127 rounded-xl → rounded-lg (card); line 144 rounded-lg → rounded-md (panel); line 146 rounded-lg → rounded-full (button)
- `app/app/instructor.tsx`: line 30 rounded-lg → rounded-md (panel); line 66 rounded-lg → rounded-full (button); line 66 rounded-md → rounded-full (button); line 87 rounded-lg → rounded-md (panel); line 93 rounded → rounded-lg (input); line 121 rounded-lg → rounded-md (panel); line 123 rounded-lg → rounded-md (panel); line 133 rounded-lg → rounded-md (panel); line 161 rounded-lg → rounded-md (panel); line 172 rounded-xl → rounded-lg (card); line 252 rounded-2xl → rounded-md (panel); line 261 rounded-xl → rounded-lg (card); line 299 rounded-lg → rounded-full (button); line 353 rounded-lg → rounded-md (panel)
- `app/app/invite/page.tsx`: line 35 rounded-2xl → rounded-lg (card); line 44 rounded-xl → rounded-full (button); line 45 rounded-xl → rounded-full (button)
- `app/app/mfa.tsx`: line 21 rounded-2xl → rounded-lg (card); line 30 rounded-xl → rounded-full (button); line 55 rounded-lg → rounded-md (panel); line 65 rounded-lg → rounded-md (panel); line 100 rounded-lg → rounded-md (panel); line 102 rounded → rounded-md (panel)
- `app/app/monitoring-admin.tsx`: line 84 rounded-xl → rounded-lg (card)
- `app/app/ops-admin.tsx`: line 38 rounded-lg → rounded-md (panel)
- `app/app/owner.tsx`: line 70 rounded-xl → rounded-md (panel); line 118 rounded → rounded-full (badge)
- `app/app/recruitment-admin.tsx`: line 45 rounded-lg → rounded-full (button); line 45 rounded-md → rounded-full (button); line 55 rounded-lg → rounded-md (panel); line 310 rounded-md → rounded-full (button); line 366 rounded-xl → rounded-md (panel); line 434 rounded-lg → rounded-md (panel); line 494 rounded-md → rounded-full (badge); line 512 rounded-lg → rounded-md (panel); line 553 rounded-xl → rounded-md (panel); line 555 rounded-lg → rounded-md (panel); line 556 rounded → rounded-full (badge); line 605 rounded-lg → rounded-md (panel); line 622 rounded-xl → rounded-md (panel); line 703 rounded-lg → rounded-md (panel); line 760 rounded-xl → rounded-md (panel); line 813 rounded-xl → rounded-md (panel)
- `app/app/shared.tsx`: line 22 rounded-xl → rounded-md (panel); line 23 rounded-2xl → rounded-md (panel); line 90 rounded-xl → rounded-md (panel); line 102 rounded-xl → rounded-md (panel)
- `app/app/shell.tsx`: line 77 rounded-lg → rounded-full (button); line 82 rounded-xl → rounded-lg (card); line 138 rounded-xl → rounded-full (button); line 145 rounded-xl → rounded-md (panel); line 156 rounded-lg → rounded-full (button); line 158 rounded-2xl → rounded-md (panel); line 162 rounded-md → rounded-full (badge); line 168 rounded-xl → rounded-md (panel); line 169 rounded-xl → rounded-full (button); line 175 focus:rounded → focus:rounded-full (button); line 187 rounded-lg → rounded-full (button); line 197 rounded-xl → rounded-full (button); line 202 rounded-xl → rounded-lg (card); line 232 rounded-lg → rounded-full (button); line 233 rounded-lg → rounded-full (button); line 236 rounded-xl → rounded-lg (card); line 248 rounded-lg → rounded-full (button); line 249 rounded-lg → rounded-full (button)
- `app/app/site-content-admin.tsx`: line 46 rounded-xl → rounded-md (panel); line 73 rounded-2xl → rounded-lg (card); line 109 rounded-xl → rounded-md (panel); line 131 rounded-2xl → rounded-lg (card)
- `app/app/student.tsx`: line 41 rounded-xl → rounded-lg (card); line 44 rounded-md → rounded-full (badge); line 54 rounded-lg → rounded-full (button); line 64 rounded-2xl → rounded-lg (card); line 65 rounded-xl → rounded-md (panel); line 80 rounded-lg → rounded-md (panel); line 86 rounded-lg → rounded-md (panel); line 92 rounded-lg → rounded-full (button); line 108 rounded-lg → rounded-md (panel); line 114 rounded-lg → rounded-md (panel); line 118 rounded-lg → rounded-md (panel); line 150 rounded-xl → rounded-md (panel); line 152 rounded-lg → rounded-md (panel); line 154 rounded-md → rounded-full (badge); line 258 rounded-2xl → rounded-md (panel); line 373 rounded-lg → rounded-md (panel); line 442 rounded-lg → rounded-md (panel)
- `app/app/ui.tsx`: line 69 rounded-2xl → rounded-lg (card); line 80 rounded-lg → rounded-full (button); line 132 rounded-xl → rounded-lg (card)
- `app/app/weekly.tsx`: line 34 rounded-md → rounded-full (badge); line 42 rounded-md → rounded-full (button); line 64 rounded-md → rounded-full (button); line 65 rounded-md → rounded-full (button); line 66 rounded-md → rounded-full (button); line 94 rounded-md → rounded-full (button); line 95 rounded-md → rounded-full (button)
- `app/assistant.tsx`: line 83 rounded-xl → rounded-lg (card); line 91 rounded-lg → rounded-md (panel); line 97 rounded-lg → rounded-md (panel); line 112 rounded-md → rounded-lg (input); line 113 rounded-md → rounded-full (button)
- `app/book-call.tsx`: line 8 rounded-md → rounded-lg (input); line 54 rounded-t-2xl → rounded-t-lg (card); line 54 sm:rounded-xl → sm:rounded-lg (card); line 60 rounded-lg → rounded-md (panel)
- `app/career/apply/apply-client.tsx`: line 25 rounded-lg → rounded-full (button); line 30 rounded-2xl → rounded-lg (card); line 144 rounded-md → rounded-full (badge); line 285 rounded-xl → rounded-md (panel); line 348 rounded-xl → rounded-md (panel); line 393 rounded-md → rounded-full (badge); line 395 rounded-xl → rounded-md (panel); line 445 rounded-xl → rounded-lg (card); line 450 rounded-xl → rounded-md (panel)
- `app/career/careers-client.tsx`: line 30 rounded-2xl → rounded-md (panel); line 46 rounded-2xl → rounded-lg (card); line 49 rounded-md → rounded-full (badge); line 55 rounded-lg → rounded-full (button); line 60 rounded-2xl → rounded-lg (card)
- `app/career/page.tsx`: line 68 rounded-2xl → rounded-lg (card); line 82 rounded-2xl → rounded-lg (card); line 101 rounded-xl → rounded-md (panel); line 112 rounded-2xl → rounded-lg (card); line 126 rounded-2xl → rounded-lg (card); line 131 rounded-2xl → rounded-lg (card)
- `app/checkout/flow.tsx`: line 16 rounded-md → rounded-lg (input)
- `app/checkout/server-pay.tsx`: line 117 rounded-md → rounded-lg (input); line 118 rounded-md → rounded-lg (input); line 134 rounded-md → rounded-full (button)
- `app/children/enquiry-form.tsx`: line 9 rounded-2xl → rounded-lg (input); line 22 rounded-2xl → rounded-md (panel); line 32 rounded-2xl → rounded-md (panel); line 72 rounded-2xl → rounded-md (panel)
- `app/children/page.tsx`: line 35 rounded-[1.75rem] → rounded-lg (card); line 48 rounded-2xl → rounded-lg (card); line 55 rounded-[2rem] → rounded-lg (card)
- `app/components.tsx`: line 138 rounded-t-2xl → rounded-t-lg (card); line 138 sm:rounded-xl → sm:rounded-lg (card); line 201 rounded-3xl → rounded-lg (card); line 207 rounded-3xl → rounded-lg (card); line 218 rounded-2xl → rounded-md (panel); line 222 rounded-xl → rounded-md (panel)
- `app/currency.tsx`: line 79 rounded-md → rounded-lg (input)
- `app/hold.tsx`: line 74 rounded-2xl → rounded-md (panel); line 152 rounded-[2rem] → rounded-lg (card)
- `app/page.tsx`: line 133 rounded-[1.75rem] → rounded-lg (card); line 169 rounded-xl → rounded-lg (card); line 254 rounded-xl → rounded-lg (card); line 268 rounded-xl → rounded-lg (card); line 301 rounded-lg → rounded-full (button)
- `app/programmes/catalogue.tsx`: line 23 rounded-xl → rounded-lg (card); line 42 rounded-xl → rounded-lg (card)
- `app/programmes/page.tsx`: line 24 rounded-xl → rounded-lg (card)

## 3. Text size in dashboards

Minimum 12 px (`text-xs`) for labels and 14 px (`text-sm`) for body text. Labels (badges, timestamps, references, table sub-lines, captions) stay at 12 px.

- `app/app/instructor-records.tsx` line 98: text-[11px] → text-xs (label below 12 px)
- `app/app/owner.tsx` line 118: text-[11px] → text-xs (label below 12 px)
- `app/app/weekly.tsx` line 34: text-[11px] → text-xs (label below 12 px)
- `app/app/shell.tsx` line 79: text-[10px] → text-xs (label below 12 px)
- `app/app/shell.tsx` line 149: text-[11px] → text-xs (label below 12 px)
- `app/app/dash.tsx` line 37: text-[0.7rem] → text-xs (label below 12 px)
- `app/app/dash.tsx` line 40: text-[0.7rem] → text-xs (label below 12 px)
- `app/app/instructor-profile.tsx` line 58: text-xs → text-sm (body text at 12 px)
- `app/app/recruitment-admin.tsx` line 346: text-xs → text-sm (body text at 12 px)
- `app/app/recruitment-admin.tsx` line 516: text-xs → text-sm (body text at 12 px)
- `app/app/recruitment-admin.tsx` line 602: text-xs → text-sm (body text at 12 px)
- `app/app/assistant.tsx` line 84: text-xs → text-sm (body text at 12 px)
- `app/app/assistant.tsx` line 86: text-xs → text-sm (body text at 12 px)
- `app/app/student.tsx` line 68: text-xs → text-sm (body text at 12 px)
- `app/app/student.tsx` line 127: text-xs → text-sm (body text at 12 px)
- `app/app/student.tsx` line 446: text-xs → text-sm (body text at 12 px)
- `app/app/student.tsx` line 455: text-xs → text-sm (body text at 12 px)
- `app/app/capacity-admin.tsx` line 105: text-xs → text-sm (body text at 12 px)
- `app/app/owner.tsx` line 189: text-xs → text-sm (body text at 12 px)
- `app/app/owner.tsx` line 190: text-xs → text-sm (body text at 12 px)
- `app/app/owner.tsx` line 191: text-xs → text-sm (body text at 12 px)
- `app/app/capacity-admin.tsx` line 73: text-xs → text-sm (body text at 12 px)
- `app/assistant.tsx` line 115 (public chat panel note): 11 px → 12 px; `app/page.tsx` line 146 (vertical programme label in the home slider): 11 px → 12 px

## 4. The floating "Ask Admissions" button

- Not shown on `/checkout/` at all.
- On phones (under 640 px) it moves out of the way, and cannot be tapped, while any form control or link inside a form (or anything marked `data-assistant-avoid`) would sit under it. It comes back as soon as the control scrolls on.
- The footer's last row has 6 rem of bottom padding on phones (`pb-24 sm:pb-6`), so the copyright line and legal links are never under the button.
- Checked in Chrome at 390 px: on /children/ 7 form controls were scrolled under the button's corner and in all 7 cases the button had moved aside. On the home page the newsletter form was checked the same way.

