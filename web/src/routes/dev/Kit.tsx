// Every shared component in every state, on one page, in `npm run dev` only. Look here before building
// something new, and add a component here when you add it to src/ui.

import { Lock, MoreHorizontal, Play, Plus, Trash2, Trophy, Upload } from "lucide-react";
import { useState, type ReactNode } from "react";
import {
  Button,
  Checkbox,
  CodeBlock,
  Collapse,
  Confirm,
  CopyField,
  Dialog,
  EmptyState,
  ErrorNotice,
  Fact,
  Facts,
  Field,
  IconButton,
  Input,
  Kbd,
  Menu,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  Mono,
  Notice,
  Page,
  Panel,
  ScoreRail,
  Select,
  SideMark,
  SkeletonRows,
  Stat,
  Switch,
  TD,
  TH,
  TR,
  TabNav,
  Table,
  Tag,
  TeamLink,
  TextLink,
  Textarea,
  Time,
  toast,
} from "@/ui";

const SWATCHES = [
  ["sunken", "bg-sunken"],
  ["canvas", "bg-canvas"],
  ["surface", "bg-surface"],
  ["raised", "bg-raised"],
  ["wash", "bg-wash"],
  ["line", "bg-line"],
  ["line-strong", "bg-line-strong"],
  ["ink-4", "bg-ink-4"],
  ["ink-3", "bg-ink-3"],
  ["ink-2", "bg-ink-2"],
  ["ink", "bg-ink"],
  ["accent", "bg-accent"],
  ["accent-soft", "bg-accent-soft"],
  ["ember", "bg-ember"],
  ["tide", "bg-tide"],
  ["ok", "bg-ok"],
  ["warn", "bg-warn"],
  ["bad", "bg-bad"],
] as const;

const TYPE = [
  ["text-3xl font-semibold", "32 / 38 semibold", "Display: one per page at most"],
  ["text-2xl font-semibold", "24 / 30 semibold", "Page title"],
  ["text-xl font-semibold", "20 / 28 semibold", "A number that matters; a dialog-sized heading"],
  ["text-lg", "16 / 24", "Prose, and the palette's input"],
  ["text-base", "14 / 20", "The interface"],
  ["text-sm", "13 / 18", "Tables, hints, secondary lines"],
  ["text-xs font-medium", "12 / 16 medium", "Column headings, tags, group labels"],
] as const;

const ROWS = [
  { rank: 1, id: "t1", name: "siphon", rating: 1916, a: 14, b: 1, d: 0 },
  { rank: 2, id: "t2", name: "ram", rating: 1817, a: 10, b: 4, d: 1 },
  { rank: 3, id: "t3", name: "Quorum", rating: 1670, a: 9, b: 5, d: 1 },
  { rank: 4, id: "t4", name: "a-team-with-a-very-long-name-that-must-truncate", rating: 1508, a: 6, b: 9, d: 0 },
];

function Row({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-3">{children}</div>;
}

export function Component() {
  const [dialog, setDialog] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [open, setOpen] = useState(false);
  const [on, setOn] = useState(true);
  return (
    <Page
      title="Component kit"
      description="The shared components of src/ui, as they render. docs/DESIGN.md says when to use each."
      meta={<Tag tone="accent">Development only</Tag>}
      actions={
        <>
          <Button>Secondary</Button>
          <Button variant="primary" icon={<Plus aria-hidden size={16} strokeWidth={1.75} />}>
            Primary action
          </Button>
        </>
      }
    >
      <TabNav
        label="Kit sections"
        tabs={[
          { to: "/dev/kit", label: "Everything", end: true },
          { to: "/dev/kit/other", label: "A second tab" },
        ]}
      />

      <Panel title="Colour roles" description="Each is a Tailwind colour: bg-surface, text-ink-2, border-line.">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          {SWATCHES.map(([name, cls]) => (
            <div key={name} className="flex items-center gap-2">
              <span className={`size-8 shrink-0 rounded-sm border border-line ${cls}`} />
              <Mono>{name}</Mono>
            </div>
          ))}
        </div>
      </Panel>

      <Panel title="Type" flush>
        <ul>
          {TYPE.map(([cls, spec, use]) => (
            <li key={cls} className="flex flex-wrap items-baseline gap-x-6 gap-y-1 border-b border-line px-4 py-2.5 last:border-b-0">
              <span className={`${cls} min-w-0 flex-1 basis-64 truncate text-ink`}>Ember strikes, Tide blocks 1500</span>
              <Mono className="w-36">{spec}</Mono>
              <span className="w-72 text-sm text-ink-3">{use}</span>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel title="Buttons">
        <div className="flex flex-col gap-4">
          <Row>
            <Button variant="primary">Upload version</Button>
            <Button>Request a scrim</Button>
            <Button variant="ghost">Cancel</Button>
            <Button variant="danger">Leave team</Button>
          </Row>
          <Row>
            <Button variant="primary" loading>
              Upload version
            </Button>
            <Button disabled>Disabled</Button>
            <Button size="sm">Small</Button>
            <Button size="lg" variant="primary">
              Large
            </Button>
            <Button icon={<Upload aria-hidden size={16} strokeWidth={1.5} />}>With an icon</Button>
            <IconButton label="More actions">
              <MoreHorizontal aria-hidden size={16} strokeWidth={1.5} />
            </IconButton>
          </Row>
        </div>
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Fields">
          <form className="flex flex-col gap-4" onSubmit={(e) => e.preventDefault()}>
            <Field label="Team name" hint="Up to 40 characters. Shown on the ladder.">
              {(c) => <Input {...c} name="name" defaultValue="Quorum" maxLength={40} autoComplete="off" />}
            </Field>
            <Field label="Join code" error="No team has this code. Check it with your captain.">
              {(c) => <Input {...c} name="code" defaultValue="DFLGFWSGS" spellCheck={false} autoComplete="off" />}
            </Field>
            <Field label="Language">
              {(c) => (
                <Select {...c} name="language" defaultValue="rust">
                  <option value="rust">Rust</option>
                  <option value="cpp">C++</option>
                  <option value="python">Python</option>
                </Select>
              )}
            </Field>
            <Field label="Note" optional>
              {(c) => <Textarea {...c} name="note" placeholder="What changed in this version…" maxLength={200} />}
            </Field>
            <Checkbox label="Make it live if it validates" hint="Your live version plays ranked matches." defaultChecked />
            <Switch label="Reveal when playback ends" hint="Turn off to check a replay in private first." checked={on} onCheckedChange={setOn} />
          </form>
        </Panel>

        <div className="flex flex-col gap-6">
          <Panel title="Tags">
            <Row>
              <Tag>Draft</Tag>
              <Tag tone="accent">Live</Tag>
              <Tag tone="ok">Validated</Tag>
              <Tag tone="warn">Provisional</Tag>
              <Tag tone="bad">Rejected</Tag>
              <Tag tone="ember">Side A</Tag>
              <Tag tone="tide">Side B</Tag>
              <Tag icon={<Lock aria-hidden size={12} strokeWidth={2} />}>Sealed</Tag>
            </Row>
          </Panel>
          <Panel title="Notices">
            <div className="flex flex-col gap-3">
              <Notice title="Ranked play is paused until 14:30">The tournament has the workers. Scrims still run.</Notice>
              <Notice tone="ok" title="Version sub4ea33d is live" />
              <Notice tone="warn" title="Your live version fails the new patch">
                Upload a version built with the current <Mono>ibc</Mono> before Friday 18:00, or your team stops being scheduled.
              </Notice>
              <ErrorNotice error={new Error("the coordinator did not answer")} retry={() => toast.success("Tried again")} />
            </div>
          </Panel>
          <Panel title="Numbers">
            <div className="grid grid-cols-3 gap-4">
              <Stat label="Rank" value="#3" hint="of 9 teams" />
              <Stat label="Rating" value="1670" hint="Ascendant" />
              <Stat label="Record" value="9–5–1" hint="15 games" />
            </div>
          </Panel>
        </div>
      </div>

      <Panel
        title="Table"
        description="13px, tabular numerals, numbers right-aligned, your own row tinted."
        flush
        actions={<Button size="sm">Export</Button>}
      >
        <Table label="Sample standings">
          <thead>
            <tr>
              <TH align="right" className="w-12">
                Rank
              </TH>
              <TH>Team</TH>
              <TH>Tier</TH>
              <TH align="right">Rating</TH>
              <TH>Games</TH>
              <TH>Last played</TH>
            </tr>
          </thead>
          <tbody>
            {ROWS.map((r) => (
              <TR key={r.id} interactive current={r.name === "Quorum"}>
                <TD align="right" className="text-ink-3">
                  {r.rank}
                </TD>
                <TD className="max-w-64">
                  <TeamLink id={r.id} name={r.name} own={r.name === "Quorum"} />
                </TD>
                <TD>{r.rank === 4 ? <Tag tone="warn">Provisional</Tag> : <span className="text-ink-2">Ascendant</span>}</TD>
                <TD align="right" className="font-medium">
                  {r.rating}
                </TD>
                <TD>
                  <ScoreRail a={r.a} b={r.b} draws={r.d} />
                </TD>
                <TD className="text-ink-3">
                  <Time iso={new Date(Date.now() - r.rank * 400_000).toISOString()} />
                </TD>
              </TR>
            ))}
          </tbody>
        </Table>
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="A match's sides">
          <div className="flex flex-col gap-3">
            <Row>
              <SideMark side="a" /> <span>Ember is side A</span>
              <SideMark side="b" /> <span>Tide is side B</span>
            </Row>
            <Row>
              <TeamLink id="t1" name="siphon" side="a" winner />
              <ScoreRail a={2} b={1} />
              <TeamLink id="t2" name="ram" side="b" />
            </Row>
            <Row>
              <Button size="sm" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
                {open ? "Hide games" : "Show games"}
              </Button>
            </Row>
            <Collapse open={open}>
              <ul className="border-t border-line pt-2 text-sm text-ink-2">
                <li>Game 1 · 80–0 · 48 turns</li>
                <li>Game 2 · 0–80 · 61 turns</li>
                <li>Game 3 · 80–35 · 92 turns</li>
              </ul>
            </Collapse>
          </div>
        </Panel>
        <Panel title="Facts and code">
          <div className="flex flex-col gap-4">
            <Facts>
              <Fact label="Team id">
                <Mono>ta33a1e504f4b</Mono>
              </Fact>
              <Fact label="Join code">
                <CopyField value="DFLGFWSGSL" label="Copy the join code" className="max-w-56" />
              </Fact>
              <Fact label="Docs">
                <TextLink to="/ladder">How ratings work</TextLink>
              </Fact>
            </Facts>
            <CodeBlock>{"./setup.sh        # Windows without bash: setup.cmd\nibc login\nibc build && ibc upload"}</CodeBlock>
            <p className="text-sm text-ink-3">
              Open the palette with <Kbd>⌘</Kbd> <Kbd>K</Kbd>.
            </p>
          </div>
        </Panel>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Panel title="Empty" flush>
          <EmptyState
            icon={<Trophy aria-hidden size={24} strokeWidth={1.5} />}
            title="No tournaments yet"
            action={<Button variant="primary">Create a tournament</Button>}
          >
            The organisers run one at the end of the contest.
          </EmptyState>
        </Panel>
        <Panel title="Loading" flush>
          <SkeletonRows rows={5} />
        </Panel>
        <Panel title="Overlays">
          <Row>
            <Button onClick={() => setDialog(true)}>Open a dialog</Button>
            <Button variant="danger" icon={<Trash2 aria-hidden size={16} strokeWidth={1.5} />} onClick={() => setConfirm(true)}>
              Confirm
            </Button>
            <Menu trigger={<Button>Menu</Button>} align="start">
              <MenuLabel>Pairing 5</MenuLabel>
              <MenuItem icon={<Play aria-hidden size={16} strokeWidth={1.5} />}>Watch</MenuItem>
              <MenuSeparator />
              <MenuItem danger>Reveal now</MenuItem>
            </Menu>
            <Button onClick={() => toast.success("Version uploaded", { description: "sub4ea33d is validating." })}>Toast</Button>
          </Row>
        </Panel>
      </div>

      <Dialog
        open={dialog}
        onOpenChange={setDialog}
        title="Request a scrim"
        description="Unranked games against another team's live version."
        footer={
          <>
            <Button onClick={() => setDialog(false)}>Cancel</Button>
            <Button variant="primary" onClick={() => setDialog(false)}>
              Request scrim
            </Button>
          </>
        }
      >
        <Field label="Games" hint="1 to 5.">
          {(c) => <Input {...c} type="number" min={1} max={5} defaultValue={3} inputMode="numeric" />}
        </Field>
      </Dialog>
      <Confirm
        open={confirm}
        onOpenChange={setConfirm}
        title="Leave Quorum?"
        description="You lose access to its submissions. You can rejoin with the join code."
        confirmLabel="Leave team"
        onConfirm={() => new Promise((r) => setTimeout(r, 600))}
      />
    </Page>
  );
}
