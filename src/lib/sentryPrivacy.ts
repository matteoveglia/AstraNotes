import type { ErrorEvent } from "@sentry/react";

const standardErrorTypes = new Set([
  "Error",
  "TypeError",
  "RangeError",
  "ReferenceError",
  "SyntaxError",
  "URIError",
  "EvalError",
  "AggregateError",
  "DOMException",
]);

/**
 * Report only exception class and bundled-code location. Review text, file
 * paths, ftrack URLs/credentials and other diagnostic context can be private.
 */
export function minimalSentryError(
  event: ErrorEvent,
  appUrl: string,
): ErrorEvent | null {
  const values = event.exception?.values;
  if (!values?.length) return null;
  const app = new URL(appUrl);
  const exceptions = values.flatMap((exception) => {
    // Preserve the existing credential-error exclusion without logging it.
    if (
      exception.type === "AuthenticationError" ||
      /credentials|api[ _-]?key|invalid username|authentication|ftrack-user/i.test(
        exception.value ?? "",
      )
    ) {
      return [];
    }

    const frames = (exception.stacktrace?.frames ?? []).flatMap((frame) => {
      if (!frame.filename) return [];
      try {
        const url = new URL(frame.filename, app);
        // Only stack locations in the app's own code are diagnostic.
        // Check protocol/host explicitly for Tauri's custom URI scheme.
        if (
          url.protocol !== app.protocol ||
          url.host !== app.host ||
          !/^\/(?:assets|src)\/[A-Za-z0-9_./-]+\.(?:[cm]?js|tsx?)$/.test(
            url.pathname,
          )
        ) {
          return [];
        }
        return [
          {
            filename: `${url.protocol}//${url.host}${url.pathname}`,
            lineno: frame.lineno,
            colno: frame.colno,
            in_app: true,
          },
        ];
      } catch {
        return [];
      }
    });
    if (!frames.length) return [];

    return [
      {
        type:
          exception.type && standardErrorTypes.has(exception.type)
            ? exception.type
            : "Error",
        value: "Error details omitted",
        stacktrace: { frames },
      },
    ];
  });
  if (!exceptions.length) return null;

  // Construct a fresh event rather than trying to identify every possible
  // place containing private text, signed media URLs or session identifiers.
  return {
    type: undefined,
    event_id: event.event_id,
    timestamp: event.timestamp,
    level: event.level,
    platform: "javascript",
    release: event.release,
    environment: event.environment,
    exception: { values: exceptions },
  };
}
