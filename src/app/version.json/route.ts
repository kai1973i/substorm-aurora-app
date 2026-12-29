import { APP_BUILD, APP_BUILD_SEQUENCE, APP_BUILD_TIME, APP_VERSION } from "@/lib/app-version";
import { appChangeNotesForVersion, appChangesForVersion } from "@/lib/changelog";

export const dynamic = "force-static";

/** Static deployment fingerprint used by the installed PWA to detect a newer build. */
export function GET() {
  const changes = appChangesForVersion(APP_VERSION);
  const notes = appChangeNotesForVersion(APP_VERSION);
  return Response.json(
    {
      version: APP_VERSION,
      build: APP_BUILD,
      builtAt: APP_BUILD_TIME,
      ...(APP_BUILD_SEQUENCE !== null ? { sequence: APP_BUILD_SEQUENCE } : {}),
      ...(changes ? { changes } : {}),
      ...(notes ? { notes } : {}),
    },
    {
      headers: {
        "Cache-Control": "no-store, max-age=0, must-revalidate",
      },
    },
  );
}
