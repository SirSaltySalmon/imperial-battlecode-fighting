// The shared components. Pages import from "@/ui". docs/DESIGN.md, "Components", says when to use which;
// /dev/kit (in `npm run dev`) shows them all.

export { Button, IconButton, type ButtonProps, type ButtonSize, type ButtonVariant } from "./Button";
export { CodeBlock, CopyButton, CopyField, Kbd, Mono } from "./Code";
export { Collapse } from "./Collapse";
export { EmptyState, Skeleton, SkeletonRows } from "./EmptyState";
export { Checkbox, Field, Input, Select, Switch, Textarea, type ControlProps } from "./Field";
export { ScoreRail, SideMark, TeamLink, TextLink, Time, type Side } from "./Match";
export { ErrorNotice, Notice } from "./Notice";
export { Confirm, Dialog, Menu, MenuItem, MenuLabel, MenuSeparator } from "./Overlay";
export { Page, TabNav, type Crumb, type PageProps, type TabItem } from "./Page";
export { Fact, Facts, Panel, Stat } from "./Panel";
export { Spinner } from "./Spinner";
export { TD, TH, TR, Table } from "./Table";
export { Tag, type Tone } from "./Tag";
export { toast } from "./toast";
export { Tooltip } from "./Tooltip";
export { acceptViewerMessage, ViewerFrame, type ViewerFrameProps, type ViewerMessage } from "./ViewerFrame";
