---
# The site's design, in the DESIGN.md format: tokens here, the reasons below. The values live in
# web/src/styles/app.css; this block names them so a reader does not need the stylesheet open. Change both in
# one commit. Colours are OKLCH (lightness chroma hue), light then dark.
name: Imperial Battlecode
surface: operate # an app people work in, not a page that sells
colors:
  sunken:       { light: "0.955 0.005 255", dark: "0.15 0.008 255",  use: "wells: inputs, code blocks" }
  canvas:       { light: "0.975 0.004 255", dark: "0.175 0.008 255", use: "the page" }
  surface:      { light: "0.995 0.002 255", dark: "0.205 0.009 255", use: "panels, tables" }
  raised:       { light: "1 0 0",           dark: "0.24 0.01 255",   use: "overlays: dialogs, menus, the palette" }
  wash:         { light: "0.94 0.006 255",  dark: "0.255 0.011 255", use: "hover, a neutral tag, a skeleton" }
  line:         { light: "0.905 0.006 255", dark: "0.285 0.01 255",  use: "hairlines" }
  line-strong:  { light: "0.62 0.012 255",  dark: "0.53 0.014 255",  use: "control borders (3:1 on every surface)" }
  ink:          { light: "0.21 0.014 255",  dark: "0.94 0.005 255",  use: "text" }
  ink-2:        { light: "0.38 0.014 255",  dark: "0.79 0.01 255",   use: "secondary text" }
  ink-3:        { light: "0.5 0.014 255",   dark: "0.67 0.012 255",  use: "labels, hints, column heads (still 4.5:1)" }
  ink-4:        { light: "0.66 0.012 255",  dark: "0.53 0.012 255",  use: "icons and placeholders of absence only; never text that must be read" }
  accent:       { light: "0.5 0.19 262",    dark: "0.5 0.18 262",    use: "the primary button's fill" }
  accent-text:  { light: "0.46 0.19 262",   dark: "0.76 0.12 262",   use: "links, the focus ring, the current item" }
  accent-soft:  { light: "0.94 0.03 262",   dark: "0.29 0.06 262",   use: "selection: the current row, the highlighted menu item" }
  ember:        { light: "0.52 0.16 45",    dark: "0.76 0.14 55",    use: "side A of a match" }
  tide:         { light: "0.47 0.09 205",   dark: "0.78 0.1 200",    use: "side B of a match" }
  ok:           { light: "0.46 0.12 152",   dark: "0.78 0.14 152",   use: "done, valid, live" }
  warn:         { light: "0.48 0.1 75",     dark: "0.82 0.12 85",    use: "needs attention soon" }
  bad:          { light: "0.5 0.19 27",     dark: "0.74 0.15 25",    use: "failed, invalid, destructive" }
typography:
  sans: "IBM Plex Sans Variable"
  mono: "IBM Plex Mono"            # code, ids, hashes, seeds, tokens, commands. Nothing else.
  weights: [400, 500, 600]
  scale:                            # Tailwind name: px / line height
    xs: "12/16"
    sm: "13/18"
    base: "14/20"
    lg: "16/24"
    xl: "20/28"
    2xl: "24/30"
    3xl: "32/38"
spacing: { unit: 4, rhythm: [4, 8, 12, 16, 24, 32, 48] }
radius: { sm: 4, md: 6, lg: 8 }
elevation: { shadow: "overlays only" }
motion:
  durations_ms: { fast: 120, base: 180, slow: 260 }
  ease_out: "cubic-bezier(0.23, 1, 0.32, 1)"
  ease_in_out: "cubic-bezier(0.77, 0, 0.175, 1)"
layout:
  sidebar: 232
  context_bar: 48
  widths: { form: "28rem", prose: "68ch", page: "70rem" }
  breakpoints: { sm: "40rem", md: "48rem", lg: "64rem", xl: "80rem" }
---

# Design

How the website looks, moves and speaks, and why. It covers `web/` and the panels of `viewer/`; the viewer's
stage (the fight itself) waits for real art and is not designed here. Code that disagrees with this file is
wrong, or this file is: fix one of them in the same change.

Build from the components in `web/src/ui` (run `npm run dev` and open `/dev/kit` to see all of them) and the
tokens in `web/src/styles/app.css`. `web/README.md` says how the code is laid out.

## Overview

**Who uses it.** People who write bots: students and engineers, at a desk, during a contest of an hour or
two, with an editor and a terminal open beside the browser. They come to answer a question fast (where is my
team, did my upload validate, why did I lose that game) and go back to their code. Organisers run the contest
and a streamed final from the same site.

**What it should feel like.** A control room for a bot league: quiet, dense, legible. The reader should feel
the tool is on their side and built by someone who uses tools like it. It is an application ("Operate"), not a
page that sells something.

**What that means in practice.**

- Information before decoration. A page is mostly tables, facts and a few actions. If an element does not
  help someone decide or do something, it goes.
- Dense but ordered. Rows are 36px, text is 14px, numbers line up. Density comes from removing chrome, not
  from shrinking text.
- Quiet by default, so the few loud things mean something: one primary action per view, colour only where it
  carries a fact.
- It behaves like a developer tool: real URLs, a command palette, keyboard access everywhere, ids you can
  copy, exact times on hover, errors that quote the server.

**The three things that make it this site and no other.**

1. **Ember and Tide.** The two sides of a match have their own two colours, used for nothing else. A square
   mark beside a team name says which side it played, and the `ScoreRail` divides a bar between them.
2. **Hatching** (`hatch`) means "something is here that you cannot see yet": a sealed pairing, a seat whose
   team is not decided. It is the visual language of the live final.
3. **Square, ruled structure.** Hairlines, 4px corners, square tags, no shadows on the page.

## Structure

The site is a shell around pages, not a header above them.

- **Sidebar** (232px, from `lg` up; a drawer below). Three groups: *Compete* (Overview, Ladder, Matches,
  Tournaments), *Your team* (Team, Submissions, Scrims; only when signed in), *Organisers* (Console, Run
  tournaments; only for organisers). The replay viewer is linked at the bottom. A group a person cannot use
  is absent, not disabled.
- **Context bar** (48px, sticky). Breadcrumbs on the left: where this page sits. On the right, the league's
  status (the current patch; "Ranked paused" during a tournament; a warning when your live version is
  invalid), the palette button, the theme toggle and the account menu. Status that is true everywhere lives
  here, so pages do not repeat it.
- **Command palette** (Ctrl/⌘ K). Go to any page or team, and run the few global actions. It opens without
  animation: it is a keyboard action.
- **Page** (`<Page>`). One per route. It sets the browser title and the breadcrumbs and draws the heading,
  one line of description, and the page's actions. Content width is `page` (70rem) for tables and dashboards,
  `prose` (68ch) for reading, `form` (28rem) for a single form, `full` for the bracket and the viewer.
- **Sections of one area are tabs that are links** (`TabNav`), so each has its own URL.
- **URLs are state.** Filters, the page number, the selected tab and the open game live in the path or the
  query string. Reload and Back keep what the person saw. Ids go in paths, never names.

Layout rules:

- Space on a 4px grid: 4, 8, 12, 16, 24, 32, 48. 24 between the blocks of a page, 16 inside a panel, 8 or 12
  between related things. Use `gap`, not margins on children.
- Related things sit close; unrelated things sit apart. Spacing groups before any border or box does.
- A `Panel` is one subject under one heading. **Panels do not nest.** Inside a panel, divide with a hairline
  or space.
- Not every page is a grid of panels. A list page is a heading and one table. A profile is facts, then a
  table. Use a panel when a page has several subjects, not to make a page look designed.
- Do not lay out identical cards in a grid as the structure of a page. Several things with the same fields
  are a table.
- Left-align. Centre only an empty state and a one-form page.
- Tables scroll sideways inside their own box on a narrow screen; the page never scrolls sideways. Below `sm`
  drop the least useful columns rather than shrinking text.
- Reserve the space of content that is loading (skeletons with the final size), so nothing jumps.
- Fixed layers: page 0, sticky bars 20, the drawer 30, overlays 40, toasts 50. No other z-index.

## Colours

Tokens are roles, not swatches: a component asks for `bg-surface` or `text-ink-2`, never for a grey by number.
Only the role colours exist as Tailwind utilities (`bg-red-500` does not compile). Both themes are designed;
neither is the inverse of the other. The site follows the system setting until the person uses the toggle.

- **Neutrals** are tinted toward the accent (hue 255, chroma under 0.015), so greys do not look dead beside
  it. Surfaces step by lightness: `sunken` < `canvas` < `surface` < `raised`. In the dark theme a higher
  surface is lighter; that, not a shadow, is the elevation. No pure black and no pure white for text.
- **One accent**, cobalt. It marks what can be done and where you are: the primary button, links, the focus
  ring, the current nav item, the selected row. Nothing is cobalt for decoration. At most one primary button
  in a view.
- **Ember (side A) and Tide (side B)** are data colours. They appear only on a side mark, a score rail, a
  health or energy reading and the like. They are never used for status, and a team is never "the orange
  team" outside one match: sides are assigned per game.
- **Status** is `ok`, `warn`, `bad`, each with a soft tint for tags and notices. Colour never carries a state
  alone: there is always a word, and usually a glyph. A win is not green and a loss is not red: results are
  words ("Won 2–1") and weight, because half of all results are losses and a page of red reads as a page of
  errors.
- **Text** uses four inks. `ink-3` is the faintest that may be read (4.5:1 everywhere); `ink-4` is for icons
  and marks of absence. Never lower contrast by opacity on text.
- `web/test/tokens.test.ts` computes the contrast of every text and status colour on every surface in both
  themes and fails the build below WCAG AA. A new token gets a line there.

## Typography

**IBM Plex Sans** for the interface and **IBM Plex Mono** for machine text, both self-hosted. Plex was drawn
for technical products, has a real italic and tabular figures, reads well at 13px, and pairs with its own
mono, so an id inside a sentence does not change voice. It is also not the default face of every generated
interface.

- Seven sizes: 12, 13, 14, 16, 20, 24, 32 (`text-xs` to `text-3xl`). 14 is the interface; 13 is tables and
  dense lists; 12 is labels and column heads; 16 is prose; 20 is a page title; 24 and 32 are for the few
  numbers a page is about (a rating, a final score) and the signed-out introduction. Nothing else.
- Three weights: 400 text, 500 labels, buttons and the thing being emphasised, 600 headings. Hierarchy comes
  from weight and colour (`ink` to `ink-3`) before size.
- Headings from 20px tighten their tracking slightly (built into the size tokens). No letter-spacing
  elsewhere, and **no uppercase labels with wide tracking**.
- Numbers that line up or change are tabular (`nums`; tables have it already). Right-align numeric columns.
- **Mono is for things a machine reads**: ids, hashes, seeds, tokens, commands, code, file names, key names
  (`Mono`, `CodeBlock`, `CopyField`, `Kbd`). It is never used to make a label look technical.
- Prose lines are at most 68 characters. Headings balance; paragraphs avoid orphans (set globally).
- Sentence case everywhere: "Create a tournament", not "Create A Tournament". British spelling: "organiser",
  "colour", "cancelled".
- Truncate long names with an ellipsis and a `title`; a team name can be 40 characters and must not break a
  row. Flex children that hold text need `min-w-0`.

## Shapes and elevation

- Radius: 4px controls and tags, 6px panels, 8px overlays. `rounded-full` is for a dot or an avatar only.
  **No pills.** A nested corner is the outer radius minus the padding, or square.
- Structure is drawn with 1px hairlines (`border-line`). Controls a person types into or toggles use
  `border-line-strong` so their edge is visible (3:1).
- **No shadows on the page.** Only things that float above it (dialog, menu, tooltip, palette, toast) have
  one, `shadow-overlay`, with a scrim under modal ones.
- Icons are lucide, 16px in text and controls (stroke 1.5), 20px at most in an empty state. One icon family,
  no emoji, no icon in a coloured tile. An icon beside a label is decoration (`aria-hidden`); an icon alone
  is an `IconButton` with a name.
- Controls are 32px high (28 small, 36 large); the pointer target is at least 40px (`hit` extends small ones).

## Motion

Motion explains a change; it is never there to be looked at. Most of the site does not move. Before
animating, ask how often a person will see it: something seen a hundred times a session (hover, a tab, the
palette) gets no movement or an instant one.

| | Duration | Used for |
|---|---|---|
| fast | 120ms | feedback to a press, a hover fill, an overlay leaving |
| base | 180ms | a state changing in place, an overlay arriving |
| slow | 260ms | something that travels: the drawer, a collapse, the reveal |

- One curve for arriving and leaving, `ease-out` `cubic-bezier(0.23, 1, 0.32, 1)`: fast at first, so the
  interface answers at once. `ease-in-out` only for something that moves across the screen and stays. Never
  `ease-in`, never linear (except a spinner), no bounce or elastic.
- Animate `transform` and `opacity` only. Never `transition: all`; name the properties.
- Things enter from where they came (a menu grows from its trigger) by 4px and a scale of 0.97, never from
  nothing. Leaving is faster than arriving.
- Keyboard-initiated actions do not animate (the palette, focus moving, a shortcut).
- A pressed button scales to 0.97. Nothing scales on hover.
- No page-load choreography, no staggered lists, no scroll-triggered effects, no looping decoration.
- `prefers-reduced-motion` keeps fades and removes movement. It is handled once (CSS variables and
  `MotionConfig reducedMotion="user"`); a component that moves something itself must honour it too.
- In React, import `m` from `motion/react-m` (the app runs `LazyMotion` in strict mode; `motion.div` throws)
  and take timings from `@/lib/motion`. CSS transitions are enough for hover and press; reach for `m` when
  something enters, leaves or changes size.

**The one authored moment** is the reveal: a sealed pairing on the bracket becoming its result. The hatching
fades, the score counts into place, the winner's row takes weight, and the line to the next round draws. It
runs once, when the reveal happens while the page is open, never on load.

## Voice and content

Plain, exact, short. Say what a developer would say to another across a desk.

- Use the words of `docs/GLOSSARY.md` and no synonyms: game, series, pairing, submission, version, live
  version, ranked, scrim, patch, organiser.
- A button says what it does: "Upload version", "Request scrim", "Reveal result". Never "Submit", "OK",
  "Confirm". A destructive confirmation repeats the verb: "Leave team".
- An error says what happened and what to do next, and quotes the server's message. Never "Something went
  wrong", never "Oops", no apology and no exclamation mark.
- An empty state says why it is empty and offers the one action that would fill it.
- Loading text ends with an ellipsis character: "Uploading…". Prefer a skeleton to a spinner for content, a
  spinner inside the button for an action.
- Numbers: ratings as integers, win rates with their game count, times relative in lists ("3 min ago") with
  the exact local time on hover, durations as "1 min 20 s". Ids shortened to 8 characters with the whole
  value in `title` and a copy button where someone would paste it.
- No marketing voice: no "seamless", "powerful", "unleash", "blazing". No emoji. No filler sentence under a
  heading that restates it.
- A page title is the noun the sidebar uses ("Ladder"), or the thing's own name ("Quorum", "Live Finals").

## Components

All in `web/src/ui`, imported from `@/ui`. Each file's comment says when to use it; `/dev/kit` shows it.

| Need | Use | Notes |
|---|---|---|
| An action | `Button` | `primary` once per view; `secondary` is the default; `ghost` in toolbars and rows; `danger` only for the destructive act itself. `loading` while its request runs. |
| An icon-only action | `IconButton` | `label` is required: it is the name and the tooltip. |
| A form control | `Field` + `Input` / `Textarea` / `Select` / `Checkbox` | The label is always visible. Errors sit under the field. `Switch` is for a setting that applies at once. |
| A state | `Tag` | One or two words, with a tone and optionally a 12px glyph. |
| A region | `Panel` | `title`, `description`, `actions`; `flush` when it holds a table. |
| Facts about one thing | `Facts` / `Fact` | A definition list. |
| A headline number | `Stat` | A row of two to four at the top of a dashboard or profile, no more. |
| Rows | `Table`, `TH`, `TR`, `TD` | `TR current` for the signed-in team's own row; `interactive` when the row holds a link. |
| A message in the page | `Notice`, `ErrorNotice` | Beside what it is about. `ErrorNotice` takes the thrown error and a retry. |
| Nothing here | `EmptyState` | Not for errors or loading. |
| Loading | `Skeleton`, `SkeletonRows`, `Spinner` | Skeletons match the size of what replaces them. |
| A focused task | `Dialog` | If it can sit in the page, it should. |
| Before something irreversible | `Confirm` | Only for what cannot be undone. |
| Actions on one thing | `Menu`, `MenuItem` | |
| Machine text | `Mono`, `CodeBlock`, `CopyField`, `CopyButton`, `Kbd` | |
| A match's sides | `SideMark`, `TeamLink`, `ScoreRail` | Ember is A, Tide is B, everywhere. |
| A time | `Time` | Relative, exact on hover. |
| A replay in the page | `ViewerFrame` | 16:9, nothing drawn over it; `live` hides the result until playback reaches it. |
| A link in text | `TextLink` | |
| Sections of an area | `TabNav` | |
| Content opening in place | `Collapse` | |
| Something that happened elsewhere | `toast` | Not for a form's error, and not when the page already shows the result. |

Every interactive thing has all of its states: rest, hover, focus-visible, pressed, disabled, busy. Every
view that loads data has all of its states: loading, empty, error, partial, full. A page section loads and
fails on its own, so one failed request does not blank the page.

A component needed by one area is built in that area's folder. It moves to `src/ui` when a second area needs
it.

## Patterns

- **A list** is a `Page` with a `Table` in a flush `Panel` (or bare). Filters sit above the table as plain
  controls and write to the query string. Paging is "Newer / Older" links, not page numbers the API cannot
  give.
- **A detail page** is the thing's name as the title, its state as a `Tag` in `meta`, its actions top right,
  `Facts` first and related tables below.
- **A form** is one column, at most `form` wide, labels above, the primary button at the bottom left, with
  the server's error shown next to the field it names or above the button. Submitting disables the button and
  shows its spinner; Enter submits; nothing is lost on an error. Destructive actions sit apart from the
  form's own button.
- **A dashboard** answers "what do I do next?" first. Lead with the state that needs action (no live version,
  an invalid one, a tournament starting), then the numbers, then recent activity.
- **A series** is shown as team A, score rail, team B; its games open under it (`Collapse`).
- **The bracket** is columns of rounds with lines between them, drawn in SVG or borders, scrolling sideways
  inside its own box. A pairing is two rows (seed, team, games won). States: `empty` and `waiting` show the
  seats not yet known as hatching; `running` has a quiet "Playing" tag; `ready` and `sealed` (the live
  rounds) are hatched where the result will be and say "Live" or "Sealed"; `done` shows the result, the
  winner in the stronger weight. Held rounds are marked once, on the round's heading, not on every pairing.
- **Secrets** (a team token, a join code) are shown on request, in a `CopyField`, with what they allow in one
  line.
- **The viewer** is framed at 16:9 with nothing drawn over it. Around it the page gives the two teams, the
  game number in its series, and links to the other games.

## Accessibility

Target WCAG 2.2 AA. It is part of done, not a pass afterwards.

- Everything works with a keyboard, in a sensible order. The focus ring is global (2px `accent-text`, 2px
  offset); do not remove or restyle it.
- Use the element that already does the job: `<button>` for actions, `<a>`/`<Link>` for navigation, `<table>`
  for tables, `<label>` for labels. No click handlers on `div`s.
- One `h1` per page (`Page` draws it); headings do not skip levels.
- Icon-only controls have names. Images and marks that carry no information are `aria-hidden`.
- State is never colour alone. Side marks carry hidden text ("Side A").
- Results of an action a person cannot see are announced: `Notice` tones `warn` and `bad` use `role="alert"`;
  toasts are a live region.
- Overlays trap focus and return it (Radix does); Escape closes them.
- Text can be zoomed to 200% and the layout holds at 320px wide.
- Do not disable zoom, do not block paste, do not rely on hover for anything a touch user needs.

## Do and do not

Do:

- Start from the question the page answers and the action it leads to.
- Use the components and tokens as they are. A one-off colour, size, radius or duration is a bug.
- Give every number its unit or its meaning, and every state a word.
- Check the page in both themes and at 390px, with a long team name, an empty list and a failed request.

Do not (each of these marks a page as generated):

- Gradient text, gradient buttons, glass or blur panels, glows, coloured shadows.
- Purple or violet anywhere; near-black with acid green; a rainbow of tag colours.
- Emoji as icons; icons in coloured rounded tiles; an icon on every heading.
- A hero with a big centred headline, a subtitle and two buttons. Three feature cards in a row.
- Small uppercase "eyebrow" labels above headings.
- Everything in a rounded card with a shadow; cards inside cards.
- Monospace for labels, navigation or headings.
- Hover effects that move or scale; entrance animations on page load.
- Giant numbers for decoration; a stat tile for a number nobody acts on.
- Placeholder copy, invented statistics, or a section that exists to fill space.

## Review checklist

Look at the screenshots, not the code, and answer each line.

1. **Squint.** Blur your eyes: is the most important thing on the page the most prominent? Is there exactly
   one primary action, or none?
2. **Swap.** Would this page look the same on any other product? If the side colours, the hatching and the
   ruled structure are absent where they belong, it is generic.
3. **States.** Loading, empty, error and full all exist and were looked at. A long name does not break the
   row. Nothing jumps when data arrives.
4. **Tokens.** No colour, size, radius, shadow or duration outside this file. No nested panels.
5. **Both themes, both sizes.** Readable and intentional in dark and light, at 1440 and 390 wide; no sideways
   page scroll.
6. **Keyboard.** Tab reaches everything in order; focus is always visible; Escape closes what opened.
7. **Words.** Sentence case, glossary terms, buttons that say what they do, errors that say what to do.
8. **Motion.** Nothing moves that does not need to; reduced motion removes movement.
9. **The banned list.** None of it.

## Decisions

| Decision | Chosen | Instead of | Because |
|---|---|---|---|
| Structure | Sidebar, context bar, palette | A header with page links | The site has three audiences' worth of pages; global status needs one home; developers expect a palette |
| Routing | Real paths | Hash routes | Shareable, Back works, the coordinator already serves `index.html` for them |
| Typeface | IBM Plex Sans and Mono | Inter, Geist, a system stack | Technical character without being the default; one family for text and code |
| Base size | 14px interface, 13px tables | 16px everywhere | Desktop tool used beside an editor; prose is still 16px |
| Colour space | OKLCH role tokens | Hex palettes by number | Even lightness steps, contrast that can be tested, two themes from one set of roles |
| Accent | Cobalt, hue 262 | Purple, green-on-black | Reads as "action" in both themes; clear of the side colours and of every status colour |
| Side colours | Ember and Tide | Red and blue | Red is reserved for failure; orange and teal stay distinct for the common colour-vision deficiencies |
| Results | Words and weight | Green wins, red losses | Losses are not errors |
| Corners | 4 / 6 / 8, square tags | Large radii, pills | Tool-like and ruled; pills read as consumer UI |
| Elevation | Hairlines; shadow on overlays only | Cards with shadows | Density, and it survives the dark theme |
| Easing | One ease-out curve | Springs by default | Predictable, quick, nothing overshoots in a dense interface |
| Labels | Sentence case | Title case, uppercase | Reads as language, not as chrome |
| Components | Radix behaviour, our own styling | A styled kit | Accessibility for free without another product's look |
| Themes | Dark and light, both designed | Dark only | Contests run in lit rooms and on projectors |

## Sources

The rules above were chosen from these, where they agree with each other and with this product; where they
disagree, the Decisions table records the choice. All were read through the
[Claude Code Frontend Design Toolkit](https://github.com/wilwaldon/Claude-Code-Frontend-Design-Toolkit) index.

- Impeccable (pbakaus): the "Operate" register, craft floor, typeset, colorize, layout, animate, polish,
  audit, critique and its rubric, harden, quieter, distill. Source of the banned list and the OKLCH approach.
- Anthropic frontend-design skill and cookbook: commit to a point of view; avoid the generic defaults.
- Vercel web-design-guidelines, composition-patterns, react-best-practices: interaction, forms, URL state,
  accessibility and loading rules.
- Emil Kowalski (design engineering, animation, review-animations, animation-performance, layout shift,
  choreography): the easing curve, the frequency test, "keyboard actions do not animate", press scale.
- design-motion-principles (kylezantos), with its performance and accessibility notes.
- Refactoring UI, web-typography and microinteractions summaries (wondelai): hierarchy by weight and colour,
  spacing scale, fewer borders.
- make-interfaces-feel-better (jakubkrehel): tabular numbers, optical details, nested radii, hit areas.
- interface-design (Dammyjay93): intent first; the swap, squint, signature and token tests.
- baseline-ui, fixing-accessibility, fixing-motion-performance, fixing-metadata (ibelick).
- ui-ux-pro-max, the Tailwind v4 kit (blencorp) and the Tailwind v4 documentation: `@theme` tokens.
- shadcn's skill and "controlled UX" (bencium): primitives over a kit; restraint.
- Web accessibility skill (addyosmani): WCAG 2.2 AA checks.
- Google's DESIGN.md format and awesome-design-md (VoltAgent): the shape of this file.

Read and not followed: taste-skill and the landing-page skills (written for marketing sites: large type,
scroll effects and motion this product does not want).
