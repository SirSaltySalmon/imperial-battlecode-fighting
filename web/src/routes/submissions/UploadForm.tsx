// Upload a version: the module, its language, a note, and whether it goes live once it validates. A wrong
// file is refused before anything is sent; the server's answer shows in the page and the new row in the
// table below.

import { useRef, useState, type FormEvent } from "react";
import { ApiError, type Language, type UploadResponse } from "@/lib/api";
import { errorText, shortId } from "@/lib/format";
import { useServerConfig } from "@/lib/queries";
import { Button, Checkbox, CodeBlock, Field, Input, Mono, Notice, Select } from "@/ui";
import { useUpload } from "./data";
import { DropFile } from "./DropFile";
import { checkFile, checkNote, cliCommand, LANGUAGES, limitsOf, limitsText, NOTE_MAX } from "./model";

export function UploadForm() {
  const limits = limitsOf(useServerConfig().data);
  const upload = useUpload();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [language, setLanguage] = useState<Language>("rust");
  const [note, setNote] = useState("");
  const [live, setLive] = useState(true);
  const [done, setDone] = useState<UploadResponse | null>(null);
  const noteError = checkNote(note);

  // The file the last check is for: a slower check of an earlier file must not overwrite it.
  const latest = useRef<File | null>(null);
  const choose = async (f: File | null) => {
    latest.current = f;
    setFile(f);
    setDone(null);
    upload.reset();
    setFileError(null);
    if (!f) return;
    let error: string | null;
    try {
      error = checkFile(f, new Uint8Array(await f.slice(0, 4).arrayBuffer()), limits);
    } catch (e) {
      error = `Could not read ${f.name}: ${e instanceof Error ? e.message : String(e)}`;
    }
    if (latest.current === f) setFileError(error);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!file) {
      setFileError("Choose the .wasm file to upload.");
      inputRef.current?.focus();
      return;
    }
    if (fileError || noteError) return;
    setDone(null);
    upload.mutate(
      { file, language, live, note },
      {
        onSuccess: (res) => {
          setDone(res);
          setFile(null);
          setNote("");
          if (inputRef.current) inputRef.current.value = "";
        },
      },
    );
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,28rem)_minmax(0,1fr)]">
      <form onSubmit={submit} className="flex max-w-form flex-col gap-4" noValidate>
        <Field label="Bot module" hint={limitsText(limits)} error={fileError}>
          {(c) => <DropFile control={c} file={file} onFile={(f) => void choose(f)} inputRef={inputRef} />}
        </Field>
        <Field label="Language" hint="Sets the fuel and memory allowance the ruleset gives the bot.">
          {(c) => (
            <Select {...c} value={language} onChange={(e) => setLanguage(e.currentTarget.value as Language)}>
              {LANGUAGES.map((l) => (
                <option key={l.value} value={l.value}>
                  {l.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Note" optional hint={`What changed, for your own list. Up to ${NOTE_MAX} characters.`} error={noteError}>
          {(c) => <Input {...c} value={note} maxLength={NOTE_MAX} placeholder="e.g. blocks earlier against ram" onChange={(e) => setNote(e.currentTarget.value)} />}
        </Field>
        <Checkbox
          label="Make it live once it validates"
          hint="Unticked, the version is kept but nothing plays it until you make it live."
          checked={live}
          onChange={(e) => setLive(e.currentTarget.checked)}
        />
        {upload.isError && <UploadError error={upload.error} />}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" variant="primary" loading={upload.isPending}>
            Upload version
          </Button>
          {done && <Uploaded res={done} />}
        </div>
      </form>
      <aside className="flex min-w-0 flex-col gap-2 text-sm text-ink-3 lg:border-l lg:border-line lg:pl-6">
        <p>From a terminal, the CLI builds in release mode and uploads in one step:</p>
        <CodeBlock>{cliCommand(live, note)}</CodeBlock>
        <p>
          <Mono>ibc submissions</Mono> lists these versions; <Mono>ibc submissions --live ID</Mono> makes one live.
        </p>
      </aside>
    </div>
  );
}

function Uploaded({ res }: { res: UploadResponse }) {
  return (
    <p role="status" className="text-base text-ink-2">
      Version <Mono title={res.submission_id}>{shortId(res.submission_id)}</Mono> validated
      {res.live ? " and is live." : ". It is not live."}
    </p>
  );
}

function UploadError({ error }: { error: unknown }) {
  const rejected = error instanceof ApiError && error.code === "invalid_wasm";
  const title = rejected
    ? "The module did not validate"
    : error instanceof ApiError && error.code === "too_large"
      ? "The module is too large"
      : "The upload failed";
  return (
    <Notice tone="bad" title={title}>
      <p className="break-words">{errorText(error)}</p>
      {rejected && <p className="mt-1">It is listed below as rejected. Fix the module and upload it again.</p>}
    </Notice>
  );
}
