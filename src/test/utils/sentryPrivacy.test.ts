import { describe, expect, it } from "vitest";
import type { ErrorEvent } from "@sentry/react";
import { minimalSentryError } from "../../lib/sentryPrivacy";

const event: ErrorEvent = {
  type: undefined,
  event_id: "synthetic-event-id",
  message: "private review",
  request: { url: "https://example.invalid/private" },
  extra: { review: "private review" },
  user: { email: "private@example.invalid" },
  breadcrumbs: [{ message: "private breadcrumb" }],
  exception: {
    values: [
      {
        type: "TypeError",
        value: "private exception",
        stacktrace: {
          frames: [
            { filename: "https://example.invalid/private.js" },
            {
              filename: "tauri://localhost/assets/app-HASH.js?token=private",
              lineno: 5,
              colno: 8,
              vars: { note: "private" },
            },
          ],
        },
      },
    ],
  },
};

describe("minimalSentryError", () => {
  it("keeps only local bundled-code locations and standard error classes", () => {
    const sanitized = minimalSentryError(event, "tauri://localhost/index.html");
    expect(sanitized?.exception?.values).toEqual([
      {
        type: "TypeError",
        value: "Error details omitted",
        stacktrace: {
          frames: [
            {
              filename: "tauri://localhost/assets/app-HASH.js",
              lineno: 5,
              colno: 8,
              in_app: true,
            },
          ],
        },
      },
    ]);
    expect(JSON.stringify(sanitized)).not.toContain("private");
  });

  it("drops errors without in-app frames or with credential errors", () => {
    expect(minimalSentryError(event, "http://tauri.localhost")).toBeNull();
    const credentialEvent: ErrorEvent = {
      ...event,
      exception: {
        values: [
          {
            ...event.exception?.values?.[0],
            type: "AuthenticationError",
          },
        ],
      },
    };
    expect(minimalSentryError(credentialEvent, "tauri://localhost")).toBeNull();
    expect(
      minimalSentryError(
        { type: undefined, message: "private" },
        "tauri://localhost",
      ),
    ).toBeNull();
  });
});
