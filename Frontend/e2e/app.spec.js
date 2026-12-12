import { test, expect } from "@playwright/test";

const MOCK_USER = {
  _id: "user_e2e_1",
  username: "e2euser",
  email: "e2e@example.com",
  totalSongsPlayed: 4,
  favoriteMood: "happy",
  moodHistory: [],
};

const HAPPY_TRACKS = [
  {
    _id: "jam_happy_1",
    title: "Morning Sunbeam",
    artist: "Solar Band",
    album: "Dawn",
    durationStr: "3:15",
    url: "https://mp3d.jamendo.com/download/track/1001/mp32",
    posterUrl: "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==",
    licenseUrl: "https://creativecommons.org/licenses/by-nc-sa/3.0/",
    shareUrl: "https://www.jamendo.com/track/1001",
    mood: "happy",
  },
];

const SAD_TRACKS = [
  {
    _id: "jam_sad_1",
    title: "Rainy Window",
    artist: "Blue Notes",
    album: "Midnight",
    durationStr: "4:02",
    url: "https://mp3d.jamendo.com/download/track/1002/mp32",
    posterUrl: "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==",
    licenseUrl: "https://creativecommons.org/licenses/by-nc-sa/3.0/",
    shareUrl: "https://www.jamendo.com/track/1002",
    mood: "sad",
  },
];

const MOCK_SUMMARY = {
  totals: {
    tracksPlayed: 12,
    minutesListened: 38.5,
    mostFrequentMood: "happy",
    skipRate: 25,
  },
  moodDistribution: [
    { mood: "happy", count: 8 },
    { mood: "sad", count: 4 },
  ],
  moodByHour: [{ weekday: 2, hour: 18, dominantMood: "happy", count: 5 }],
  dailyListening: [
    { date: "2026-12-08", minutes: 12.5 },
    { date: "2026-12-09", minutes: 26 },
  ],
  skipRateByMood: [{ mood: "happy", plays: 8, skipRate: 25 }],
  topArtists: [{ artist: "Solar Band", plays: 7 }],
};

test("full user flow with mocked API: login -> Listen queue -> mood override -> Insights -> History", async ({ page }) => {
  let loggedIn = false;
  const streamMoodsRequested = [];

  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const { pathname, searchParams } = url;

    if (pathname.endsWith("/api/auth/login")) {
      loggedIn = true;
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ message: "User logged in successfully", user: MOCK_USER }),
      });
    }

    if (pathname.endsWith("/api/auth/get-me")) {
      if (!loggedIn) {
        return route.fulfill({
          status: 401,
          contentType: "application/json",
          body: JSON.stringify({ message: "Unauthorized" }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true, user: MOCK_USER }),
      });
    }

    if (pathname.endsWith("/api/songs/stream")) {
      const mood = searchParams.get("mood") || "happy";
      streamMoodsRequested.push(mood);
      const tracks = mood === "sad" ? SAD_TRACKS : HAPPY_TRACKS;
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(tracks),
      });
    }

    if (pathname.endsWith("/api/events/mood")) {
      return route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ _id: "mood_e2e_1", mood: "sad", source: "manual" }),
      });
    }

    if (pathname.endsWith("/api/events/play")) {
      return route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ _id: "play_e2e_1" }),
      });
    }

    if (pathname.includes("/api/events/play/") && pathname.endsWith("/end")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ _id: "play_e2e_1", endedBy: "switched" }),
      });
    }

    if (pathname.endsWith("/api/events/history")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          events: [
            {
              _id: "mood_hist_1",
              mood: "happy",
              source: "manual",
              createdAt: "2026-12-09T12:00:00.000Z",
            },
          ],
          total: 1,
          page: 1,
          totalPages: 1,
        }),
      });
    }

    if (pathname.endsWith("/api/analytics/summary")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(MOCK_SUMMARY),
      });
    }

    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: true }),
    });
  });

  // 1. Login
  await page.goto("/login");
  await page.getByLabel("Email").fill("e2e@example.com");
  await page.getByLabel("Password").fill("password123");
  await page.getByRole("button", { name: "Sign in" }).click();

  // 2. Listen shows queue
  await expect(page.getByText("Morning Sunbeam").first()).toBeVisible();
  await expect(page.getByText("Solar Band").first()).toBeVisible();

  // 3. Manual mood override triggers a new /api/songs/stream request
  const streamResponsePromise = page.waitForResponse(
    (res) => res.url().includes("/api/songs/stream") && res.url().includes("mood=sad")
  );
  await page.locator("#mood-select").selectOption("sad");
  await streamResponsePromise;
  await expect(page.getByText("Rainy Window").first()).toBeVisible();
  expect(streamMoodsRequested).toContain("sad");

  // 4. Insights renders from mocked summary
  await page.getByRole("link", { name: "Insights" }).click();
  await expect(page.getByText("39 min").first()).toBeVisible();
  await expect(page.getByText("Solar Band").first()).toBeVisible();

  // 5. History export control is present
  await page.getByRole("link", { name: "History" }).click();
  await expect(page.getByRole("button", { name: "Export CSV" })).toBeVisible();
});
