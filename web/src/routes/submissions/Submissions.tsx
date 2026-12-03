// `/submissions`: is my bot in, and which version is playing? The live version's standing first, then the
// upload form, then every version the team has uploaded.

import { RequireTeam } from "@/app/guards";
import { Page, Panel } from "@/ui";
import { LiveState } from "./LiveState";
import { UploadForm } from "./UploadForm";
import { Versions } from "./Versions";

export function Component() {
  return (
    <RequireTeam title="Submissions" why="Versions belong to a team: join or create one to upload your bot.">
      <Page title="Submissions">
        <LiveState />
        <Panel title="Upload a version">
          <UploadForm />
        </Panel>
        <Versions />
      </Page>
    </RequireTeam>
  );
}
