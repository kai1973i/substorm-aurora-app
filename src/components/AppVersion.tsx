import { APP_BUILD, APP_BUILD_TIME, APP_BUILD_TITLE, APP_VERSION, APP_VERSION_LABEL, formatBuildId } from "@/lib/app-version";
import {
  APP_CHANGE_CATEGORY_LABELS,
  appChangeNotesForEntry,
  appChangelogTimeline,
  appLinkHref,
  type AppChangeEntry,
  type AppChangeNote,
} from "@/lib/changelog";

function formatDate(date: string | undefined): string {
  if (!date) return "Datum nicht erfasst";
  const ms = Date.parse(date);
  if (!Number.isFinite(ms)) return "Datum nicht erfasst";
  return new Date(ms).toLocaleDateString("de-DE", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "UTC",
  });
}

function entryDate(entry: AppChangeEntry): string | undefined {
  if (entry.date) return entry.date;
  if (entry.version === APP_VERSION && APP_BUILD !== "local" && Date.parse(APP_BUILD_TIME) > 0) {
    return APP_BUILD_TIME.slice(0, 10);
  }
  return undefined;
}

function entryBuild(entry: AppChangeEntry): string | undefined {
  if (entry.build) return formatBuildId(entry.build);
  if (entry.version === APP_VERSION && APP_BUILD !== "local") return formatBuildId(APP_BUILD);
  return undefined;
}

function NoteList({ notes }: { notes: AppChangeNote[] }) {
  return (
    <ul className="tight release-notes">
      {notes.map((note, index) => {
        const href = appLinkHref(note.link);
        return (
          <li key={`${index}-${note.text}`} data-release-note-category={note.category}>
            <span className={`release-category release-category-${note.category}`}>
              {APP_CHANGE_CATEGORY_LABELS[note.category]}
            </span>{" "}
            {href ? (
              <a href={href} className="release-note-link">
                {note.text}
              </a>
            ) : (
              note.text
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Visible app version, build ID, release notes for the running version and full history. */
export default function AppVersion() {
  const timeline = appChangelogTimeline();
  const currentEntry = timeline.find((entry) => entry.version === APP_VERSION);
  const currentNotes = currentEntry ? appChangeNotesForEntry(currentEntry) : null;
  return (
    <div className="app-version-block">
      <p
        className="app-version"
        data-app-version={APP_VERSION}
        data-app-build={APP_BUILD}
        title={APP_BUILD_TITLE}
      >
        {APP_VERSION_LABEL}
      </p>
      {currentNotes && currentNotes.length > 0 ? (
        <details className="app-changelog" data-app-changelog={APP_VERSION}>
          <summary>Was ist neu in Version {APP_VERSION}?</summary>
          <NoteList notes={currentNotes} />
        </details>
      ) : null}
      {timeline.length > 0 ? (
        <details
          className="app-changelog app-version-history"
          id="versionsverlauf"
          data-app-version-history
        >
          <summary>Versionsverlauf ({timeline.length} Versionen)</summary>
          <ol className="version-history-list">
            {timeline.map((entry) => {
              const build = entryBuild(entry);
              return (
                <li key={entry.version} className="version-history-entry" data-version={entry.version}>
                  <p className="version-history-head">
                    <strong>Version {entry.version}</strong>{" "}
                    <span className="muted">
                      {formatDate(entryDate(entry))} · {build ? `Build ${build}` : "Build nicht erfasst"}
                    </span>
                  </p>
                  <NoteList notes={appChangeNotesForEntry(entry)} />
                </li>
              );
            })}
          </ol>
        </details>
      ) : null}
    </div>
  );
}
