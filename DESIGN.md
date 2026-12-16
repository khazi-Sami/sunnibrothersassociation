# Sunni Brothers Association design system

This guide defines a calm, clear visual language for community services, Islamic learning and academy operations. It applies to the public website, administrator and teacher tools, student learning, attendance, fees, finance and daily reports.

## Design principles

- Keep the interface welcoming, respectful and easy to understand.
- Give people one clear next action in each important area.
- Use emerald, forest green, ivory and muted gold with restraint.
- Reserve decorative Islamic geometry for quiet background detail.
- Prefer clear content hierarchy and functional layouts over ornamental effects.
- Keep real status and permissions visible. A visual refresh must not change API behavior, authentication, authorization, stored records, caching or deployment regions.

## Color tokens

The CSS custom properties live in [`app/design-system.css`](./app/design-system.css). Use those tokens before adding a new color.

| Token | Value | Use |
| --- | --- | --- |
| `--background` | `#F6F5EE` | Main page canvas |
| `--surface` | `#FFFEFA` | Cards and working surfaces |
| `--surface-strong` | `#FFFDF7` | Inputs, dialogs and focused content |
| `--surface-dark` | `#153F33` | Primary forest-green surfaces |
| `--foreground` | `#24372F` | Default body text |
| `--ink` | `#1B3027` | Headings and prominent text |
| `--brand` | `#176B4F` | Emerald actions and links |
| `--brand-strong` | `#124A38` | Primary buttons and selected states |
| `--brand-soft` | `#E4EEE8` | Quiet selected and icon surfaces |
| `--gold` | `#C6A75E` | Decorative accents and large highlights |
| `--gold-ink` | `#71551F` | Small gold-toned labels on light surfaces |
| `--text-muted` | `#53655C` | Secondary body copy |
| `--line` | `#DCDED5` | Borders and table separators |
| `--sba-danger` | `#A13732` | Errors and destructive actions |

Use white text on the strong forest or emerald tokens. Small text on light surfaces should use `--foreground`, `--text-muted` or `--gold-ink`. Gold is an accent and should not carry an unlabelled state.

## Typography

- Use Manrope for navigation, forms, tables, status labels and workspace headings.
- Use Playfair Display for selected editorial or reflective public-page headings.
- Keep body copy comfortable to read at 16px or larger on mobile. Use concise line lengths around 65–75 characters for longer paragraphs.
- Use tabular numerals for counts, currency, dates and report values.
- Arabic text uses system-supported Naskh-style fallbacks. Keep the Quran content language-tagged with `lang="ar"`, set its direction to RTL and preserve its line height and shaping features.
- Do not fetch additional web fonts or add font packages for this visual system. This keeps Arabic fallback dependable and avoids added runtime or build dependencies.

## Spacing and shape

Use the spacing tokens `--space-1` through `--space-7` for new CSS.

| Token | Value |
| --- | --- |
| `--space-1` | 4px |
| `--space-2` | 8px |
| `--space-3` | 12px |
| `--space-4` | 16px |
| `--space-5` | 24px |
| `--space-6` | 32px |
| `--space-7` | 48px |

- Use 18–20px corners for primary panels and 10–14px corners for controls.
- Use a light, offset shadow only when it clarifies elevation. Avoid broad blur and stacked card surfaces.
- Keep content to a readable maximum width. Tables may scroll within their own boundary on narrow screens.
- Use CSS logical properties where direction can change.

## Components

### Administration workspace

- Keep navigation grouped by real, working destinations. Do not add links for planned modules until the destination exists.
- Put the current page in a breadcrumb and keep global admin search available from a keyboard shortcut and a visible button.
- Search only server-authorized records. Return a small bounded result set and send each result to an existing filtered list or detail page.
- Use server-side pagination for long people lists. Keep filters and sort order explicit, and retain the current rows while a background refresh is in progress.
- Put date and academic-year controls next to centre metrics. Make date boundaries explicit in the centre's Asia/Kolkata timezone.
- Put common attendance, fee collection, admissions, class and report actions within one click of the overview.
- Pair notification counts with a named notification destination. Counts must come from the user's authorized scope.

### Navigation

- Keep the public header focused on the main destinations and one primary action.
- Keep workspace navigation persistent and visibly identify the active destination with text, color and `aria-current="page"` where links are used.
- Make mobile navigation operable by touch and keyboard. Keep all existing routes reachable through the navigation or page links.
- Give icon-only controls an accessible name. Use visible text for important actions whenever space allows.

### Buttons and links

- Use a solid forest-green primary action, an outlined or ivory secondary action and a clearly distinct destructive treatment.
- Keep interactive targets at least 44px high on touch layouts with a visible pressed and focus state.
- Use a semantic button for actions and a link for navigation. Indicate disabled and asynchronous states without implying success.
- Avoid animation that shifts layout or obscures the result of an action.

### Forms

- Pair every input with a visible label. Keep labels, validation and errors associated with the relevant control.
- Use mobile-safe text sizes, native autocomplete, keyboard access and paste support.
- Keep error messages close to the field and provide a clear correction path.
- Ensure dialogs have a visible close or cancel action and do not hide the focused control.

### Tables, reports and status

- Use a quiet header surface, readable row spacing and persistent column labels on wide layouts.
- On small screens, preserve all values and their labels while allowing contained horizontal scrolling or an existing card presentation.
- Pair status color with readable text. Avoid relying on color alone for attendance, fees, class lifecycle or account state.
- Use tabular numerals for financial summaries and attendance counts. Retain the current report semantics and print layout.

## Responsive layout

- Design from a 390px mobile viewport upward. Support tablet widths around 768px and desktop widths at 1280px and above.
- Prevent document-level horizontal scrolling. Constrain wide tables and filters to their local regions.
- Keep primary buttons full width only when that improves mobile clarity. Preserve the established desktop grid.
- Respect safe areas and browser zoom. Do not set a maximum-scale viewport restriction.

## Accessibility, Arabic and RTL

- Use semantic landmarks, a logical heading hierarchy, visible focus rings and keyboard-operable navigation and controls.
- Maintain at least 4.5:1 contrast for body text and 3:1 for large text and meaningful non-text controls.
- Do not convey attendance, fee or class state by color alone.
- Honor `prefers-reduced-motion`. Content must remain visible when motion is reduced, unavailable or blocked.
- Use `lang="ar"` and `dir="rtl"` on Arabic content. Use `dir="auto"` for user-entered names or mixed-language text when its direction is unknown.
- Keep mixed-direction identifiers, dates and currency readable. Prefer `text-align: start`, logical margins and isolated inline direction for embedded Arabic phrases.
- Test focus visibility with sticky navigation and dialogs at the viewport edges.

## Motion and performance

- Keep navigation and controls static by default. Restrict motion to short, optional feedback that does not carry information.
- Do not add continuously moving backgrounds, scroll-triggered visibility dependencies or expensive filter effects.
- Keep Next.js image sizing explicit and avoid adding large libraries or paid services for design effects.
- Do not introduce a new design cache or bypass existing session, authorization or cache invalidation behavior.

## Verification checklist

- Capture a normal-motion and reduced-motion render. All content remains visible in both.
- Check mobile, tablet and desktop widths for overflow, readable controls and reachable actions.
- Check keyboard focus order, active navigation, field labels, dialog dismissal and status text.
- Check Quran Arabic shaping and a local RTL layout sample.
- Re-run the affected authorization, education, attendance, fee, finance and reporting tests. Keep YouTube playback, Google Meet, student approval and classroom questions working.
- Use screenshots as evidence for the tested commit. Preview verification must stay isolated from production data and deployment.
- For administration, check search access controls, pagination boundaries, filter state, academic-year/date selection and unread notification updates.

## Reviewed design references

These guidelines informed this system. Their source repositories were reviewed before implementation, and no external package or installation script was run.

- [UI/UX Pro Max skill and UX reference](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill)
- [Impeccable skill and craft floor](https://github.com/pbakaus/impeccable)
- [Anthropic frontend design skill](https://github.com/anthropics/skills/tree/main/skills/frontend-design)
- [Vercel Web Interface Guidelines](https://github.com/vercel-labs/web-interface-guidelines)
