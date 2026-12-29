import {
  buildGoogleHealthDailyRollupBody,
  buildGoogleHealthDailyRollupUrl,
  buildGoogleHealthStepsReconcileUrl,
  buildGoogleHealthStepsListUrl,
  buildGoogleHealthWeightListUrl,
  fetchGoogleHealthDailyMetrics,
  fetchGoogleHealthWeight,
  fetchGoogleHealthSteps,
  fetchGoogleHealthStepsDailyRollup,
  fetchGoogleHealthStepsReconcile,
  normalizeGoogleHealthDailyMetrics,
  normalizeGoogleHealthWeightMetrics,
} from "./dailyMetrics";
import type { GoogleHealthPocRange, GoogleHealthPocTargetResult } from "./poc";

const range: GoogleHealthPocRange = {
  startDate: "2026-06-02",
  endDate: "2026-06-04",
  endExclusiveDate: "2026-06-05",
};

function okResult(
  key: "sleep" | "heartRateVariability" | "restingHeartRate",
  dataPoints: unknown[],
): GoogleHealthPocTargetResult {
  return {
    ok: true,
    key,
    label: key,
    dataType: key,
    filter: "",
    pageCount: 1,
    dataPoints,
    nextPageToken: null,
  };
}

describe("Google Health daily metrics", () => {
  it("steps dailyRollUp のURLとbodyを組み立てる", () => {
    expect(buildGoogleHealthDailyRollupUrl("steps")).toBe(
      "https://health.googleapis.com/v4/users/me/dataTypes/steps/dataPoints:dailyRollUp",
    );

    expect(buildGoogleHealthDailyRollupBody(range)).toEqual({
      range: {
        start: { date: { year: 2026, month: 6, day: 2 } },
        end: { date: { year: 2026, month: 6, day: 5 } },
      },
      windowSizeDays: 1,
      pageSize: 3,
      dataSourceFamily: "users/me/dataSourceFamilies/google-wearables",
    });
  });

  it("steps list fallback のURLを組み立てる", () => {
    const url = new URL(buildGoogleHealthStepsListUrl(range));

    expect(url.origin + url.pathname).toBe(
      "https://health.googleapis.com/v4/users/me/dataTypes/steps/dataPoints",
    );
    expect(url.searchParams.get("pageSize")).toBe("10000");
    expect(url.searchParams.get("filter")).toBe(
      "steps.interval.civil_start_time >= \"2026-06-02\" AND steps.interval.civil_start_time < \"2026-06-05\"",
    );
  });

  it("steps reconcile のURLを組み立てる", () => {
    const url = new URL(buildGoogleHealthStepsReconcileUrl(range));

    expect(url.origin + url.pathname).toBe(
      "https://health.googleapis.com/v4/users/me/dataTypes/steps/dataPoints:reconcile",
    );
    expect(url.searchParams.get("pageSize")).toBe("10000");
    expect(url.searchParams.get("dataSourceFamily")).toBe("users/me/dataSourceFamilies/all-sources");
    expect(url.searchParams.get("filter")).toBe(
      "steps.interval.civil_start_time >= \"2026-06-02\" AND steps.interval.civil_start_time < \"2026-06-05\"",
    );
  });

  it("weight list のURLを組み立てる", () => {
    const url = new URL(buildGoogleHealthWeightListUrl(range));

    expect(url.origin + url.pathname).toBe(
      "https://health.googleapis.com/v4/users/me/dataTypes/weight/dataPoints",
    );
    expect(url.searchParams.get("pageSize")).toBe("10000");
    expect(url.searchParams.get("filter")).toBe(
      "weight.sample_time.civil_time >= \"2026-06-02\" AND weight.sample_time.civil_time < \"2026-06-05\"",
    );
  });

  it("steps reconcile をGETで取得する", async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      new Response(JSON.stringify({
        dataPoints: [{ steps: { count: "1234" } }],
      }), { status: 200 }),
    );

    const result = await fetchGoogleHealthStepsReconcile({
      range,
      accessToken: "access-token",
      fetchImpl,
    });

    expect(result.ok).toBe(true);
    if (result.ok && result.source === "reconcile") {
      expect(result.source).toBe("reconcile");
      expect(result.dataPoints).toEqual([{ steps: { count: "1234" } }]);
      expect(result.nextPageToken).toBeNull();
    }

    expect(fetchImpl).toHaveBeenCalledWith(
      expect.stringContaining("/users/me/dataTypes/steps/dataPoints:reconcile?"),
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer access-token",
          Accept: "application/json",
        }),
      }),
    );
  });

  it("steps dailyRollUp をPOSTで取得する", async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      new Response(JSON.stringify({
        rollupDataPoints: [{ steps: { countSum: "1234" } }],
      }), { status: 200 }),
    );

    const result = await fetchGoogleHealthStepsDailyRollup({
      range,
      accessToken: "access-token",
      fetchImpl,
    });

    expect(result.ok).toBe(true);
    if (result.ok && result.source === "dailyRollUp") {
      expect(result.source).toBe("dailyRollUp");
      expect(result.rollupDataPoints).toEqual([{ steps: { countSum: "1234" } }]);
      expect(result.nextPageToken).toBeNull();
    }

    expect(fetchImpl).toHaveBeenCalledWith(
      "https://health.googleapis.com/v4/users/me/dataTypes/steps/dataPoints:dailyRollUp",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          Authorization: "Bearer access-token",
          "Content-Type": "application/json",
        }),
      }),
    );
  });

  it("weight をGETで取得して正規化する", async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      new Response(JSON.stringify({
        dataPoints: [
          {
            name: "users/me/dataTypes/weight/dataPoints/weight-1",
            weight: {
              sampleTime: {
                physicalTime: "2026-06-01T23:10:00Z",
                utcOffset: "32400s",
                civilTime: { date: { year: 2026, month: 6, day: 2 } },
              },
              weightGrams: 72500,
            },
          },
        ],
      }), { status: 200 }),
    );

    const result = await fetchGoogleHealthWeight({
      range,
      accessToken: "access-token",
      fetchImpl,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.weightMetrics).toEqual({
        metrics: [
          {
            date: "2026-06-02",
            weightKg: 72.5,
            sampleTime: "2026-06-01T23:10:00.000Z",
            dataPointName: "users/me/dataTypes/weight/dataPoints/weight-1",
          },
        ],
        skipped: [],
      });
    }
    expect(fetchImpl).toHaveBeenCalledWith(
      expect.stringContaining("/users/me/dataTypes/weight/dataPoints?"),
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer access-token",
          Accept: "application/json",
        }),
      }),
    );
  });

  it("steps はreconcileを優先して取得する", async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      new Response(JSON.stringify({
        dataPoints: [
          {
            steps: {
              count: "456",
              interval: {
                civilStartTime: { date: { year: 2026, month: 6, day: 2 } },
              },
            },
          },
        ],
      }), { status: 200 }),
    );

    const result = await fetchGoogleHealthSteps({
      range,
      accessToken: "access-token",
      fetchImpl,
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result.ok).toBe(true);
    if (result.ok && result.source === "reconcile") {
      expect(result.dataPoints).toEqual([
        {
          steps: {
            count: "456",
            interval: {
              civilStartTime: { date: { year: 2026, month: 6, day: 2 } },
            },
          },
        },
      ]);
    }
  });

  it("steps dailyRollUp が400の場合はlistでフォールバック取得する", async () => {
    const details = [{ reason: "invalidRange" }];
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({
          error: {
            message: "reconcile is temporarily unavailable",
          },
        }), { status: 500 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({
          error: {
            message: "Invalid argument in request.",
            details,
          },
        }), { status: 400 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({
          dataPoints: [
            {
              steps: {
                count: "123",
                interval: {
                  civilStartTime: { date: { year: 2026, month: 6, day: 2 } },
                },
              },
            },
          ],
        }), { status: 200 }),
      );

    const result = await fetchGoogleHealthSteps({
      range,
      accessToken: "access-token",
      fetchImpl,
    });

    expect(result.ok).toBe(true);
    if (result.ok && result.source === "listFallback") {
      expect(result.source).toBe("listFallback");
      expect(result.fallbackFrom).toEqual({
        source: "dailyRollUp",
        status: 400,
        message: "Invalid argument in request.",
        details,
      });
      expect(result.attempts).toEqual([
        {
          source: "reconcile",
          ok: false,
          status: 500,
          message: "reconcile is temporarily unavailable",
        },
        {
          source: "dailyRollUp",
          ok: false,
          status: 400,
          message: "Invalid argument in request.",
        },
        {
          source: "listFallback",
          ok: true,
          status: 200,
        },
      ]);
      expect(result.dataPoints).toEqual([
        {
          steps: {
            count: "123",
            interval: {
              civilStartTime: { date: { year: 2026, month: 6, day: 2 } },
            },
          },
        },
      ]);
    }

    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(fetchImpl).toHaveBeenNthCalledWith(
      3,
      expect.stringContaining("/users/me/dataTypes/steps/dataPoints?"),
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer access-token",
          Accept: "application/json",
        }),
      }),
    );
  });

  it("steps dailyRollUp が400以外で失敗した場合はフォールバックしない", async () => {
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({
          error: {
            message: "reconcile is temporarily unavailable",
          },
        }), { status: 500 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({
          error: {
            message: "Required OAuth scope(s) are missing for this operation.",
          },
        }), { status: 403 }),
      );

    const result = await fetchGoogleHealthSteps({
      range,
      accessToken: "access-token",
      fetchImpl,
    });

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(result).toEqual({
      ok: false,
      dataType: "steps",
      source: "dailyRollUp",
      status: 403,
      message: "Required OAuth scope(s) are missing for this operation.",
      attempts: [
        {
          source: "reconcile",
          ok: false,
          status: 500,
          message: "reconcile is temporarily unavailable",
        },
        {
          source: "dailyRollUp",
          ok: false,
          status: 403,
          message: "Required OAuth scope(s) are missing for this operation.",
        },
      ],
    });
  });

  it("steps reconcile が403の場合はフォールバックしない", async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      new Response(JSON.stringify({
        error: {
          message: "Required OAuth scope(s) are missing for this operation.",
        },
      }), { status: 403 }),
    );

    const result = await fetchGoogleHealthSteps({
      range,
      accessToken: "access-token",
      fetchImpl,
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      ok: false,
      dataType: "steps",
      source: "reconcile",
      status: 403,
      message: "Required OAuth scope(s) are missing for this operation.",
      attempts: [
        {
          source: "reconcile",
          ok: false,
          status: 403,
          message: "Required OAuth scope(s) are missing for this operation.",
        },
      ],
    });
  });

  it("同日の複数 weight は同期候補から除外して理由を返す", () => {
    const result = normalizeGoogleHealthWeightMetrics([
      {
        weight: {
          sampleTime: {
            civilTime: { date: { year: 2026, month: 6, day: 2 } },
            physicalTime: "2026-06-01T22:00:00Z",
            utcOffset: "32400s",
          },
          weightGrams: 72100,
        },
      },
      {
        weight: {
          sampleTime: {
            civilTime: { date: { year: 2026, month: 6, day: 2 } },
            physicalTime: "2026-06-01T23:00:00Z",
            utcOffset: "32400s",
          },
          weightGrams: 72200,
        },
      },
      {
        weight: {
          sampleTime: {
            physicalTime: "2026-06-02T22:00:00Z",
            utcOffset: "32400s",
          },
          weightGrams: 72300,
        },
      },
      {
        weight: {
          sampleTime: {
            civilTime: { date: { year: 2026, month: 6, day: 4 } },
          },
          weightGrams: 0,
        },
      },
    ]);

    expect(result.metrics).toEqual([
      {
        date: "2026-06-03",
        weightKg: 72.3,
        sampleTime: "2026-06-02T22:00:00.000Z",
        dataPointName: null,
      },
    ]);
    expect(result.skipped).toEqual([
      {
        date: "2026-06-02",
        reason: "multiple_weight_logs",
        count: 2,
        message: "Google Health の体重ログが同日に2件あるためスキップしました。",
      },
      {
        date: "2026-06-04",
        reason: "invalid_weight_value",
        message: "Google Health の体重値が不正なためスキップしました。",
      },
    ]);
  });

  it("raw response を日次メトリクスへ正規化する", () => {
    const sourceResults: GoogleHealthPocTargetResult[] = [
      okResult("sleep", [
        {
          sleep: {
            interval: {
              startTime: "2026-06-02T15:34:00Z",
              endTime: "2026-06-02T20:29:00Z",
              endUtcOffset: "32400s",
            },
            summary: {
              minutesAsleep: "290",
              stagesSummary: [
                { type: "LIGHT", minutes: "162", count: "6" },
                { type: "DEEP", minutes: "54", count: "2" },
                { type: "REM", minutes: "74", count: "3" },
              ],
            },
          },
        },
        {
          sleep: {
            interval: {
              startTime: "2026-06-03T15:02:00Z",
              endTime: "2026-06-03T20:38:00Z",
              endUtcOffset: "32400s",
            },
            summary: {
              minutesAsleep: "327",
              stagesSummary: [
                { type: "DEEP", minutes: "63", count: "4" },
              ],
            },
          },
        },
      ]),
      okResult("heartRateVariability", [
        {
          dailyHeartRateVariability: {
            date: { year: 2026, month: 6, day: 3 },
            averageHeartRateVariabilityMilliseconds: 125.8,
          },
        },
        {
          dailyHeartRateVariability: {
            date: { year: 2026, month: 6, day: 4 },
            averageHeartRateVariabilityMilliseconds: 128.8,
          },
        },
      ]),
      okResult("restingHeartRate", [
        {
          dailyRestingHeartRate: {
            date: { year: 2026, month: 6, day: 2 },
            beatsPerMinute: "45",
          },
        },
        {
          dailyRestingHeartRate: {
            date: { year: 2026, month: 6, day: 4 },
            beatsPerMinute: "43",
          },
        },
      ]),
    ];

    const result = normalizeGoogleHealthDailyMetrics({
      range,
      stepsRollupDataPoints: [
        {
          civilStartTime: { date: { year: 2026, month: 6, day: 2 } },
          steps: { countSum: "12000" },
        },
        {
          civilStartTime: { date: { year: 2026, month: 6, day: 4 } },
          steps: { countSum: "8000" },
        },
      ],
      sourceResults,
    });

    expect(result).toEqual([
      {
        date: "2026-06-02",
        stepCount: 12000,
        sleepMinutes: null,
        deepSleepMinutes: null,
        sleepBedAt: null,
        sleepWakeAt: null,
        hrvMs: null,
        rhrBpm: 45,
      },
      {
        date: "2026-06-03",
        stepCount: null,
        sleepMinutes: 290,
        deepSleepMinutes: 54,
        sleepBedAt: "2026-06-02T15:34:00.000Z",
        sleepWakeAt: "2026-06-02T20:29:00.000Z",
        hrvMs: 125.8,
        rhrBpm: null,
      },
      {
        date: "2026-06-04",
        stepCount: 8000,
        sleepMinutes: 327,
        deepSleepMinutes: 63,
        sleepBedAt: "2026-06-03T15:02:00.000Z",
        sleepWakeAt: "2026-06-03T20:38:00.000Z",
        hrvMs: 128.8,
        rhrBpm: 43,
      },
    ]);
  });

  it("steps list dataPoints は日付ごとに合算する", () => {
    const result = normalizeGoogleHealthDailyMetrics({
      range: {
        startDate: "2026-06-02",
        endDate: "2026-06-02",
        endExclusiveDate: "2026-06-03",
      },
      sourceResults: [],
      stepsRollupDataPoints: [
        {
          dataSource: { platform: "FITBIT" },
          steps: {
            count: "100",
            interval: {
              civilStartTime: { date: { year: 2026, month: 6, day: 2 } },
            },
          },
        },
        {
          dataSource: { platform: "FITBIT" },
          steps: {
            count: "250",
            interval: {
              startTime: "2026-06-01T15:00:00Z",
              startUtcOffset: "32400s",
            },
          },
        },
        {
          dataSource: { platform: "HEALTH_KIT" },
          steps: {
            count: "9999",
            interval: {
              civilStartTime: { date: { year: 2026, month: 6, day: 2 } },
            },
          },
        },
      ],
    });

    expect(result).toEqual([
      {
        date: "2026-06-02",
        stepCount: 350,
        sleepMinutes: null,
        deepSleepMinutes: null,
        sleepBedAt: null,
        sleepWakeAt: null,
        hrvMs: null,
        rhrBpm: null,
      },
    ]);
  });

  it("stagesSummary がない睡眠は stages のDEEP区間から深い睡眠時間を算出する", () => {
    const result = normalizeGoogleHealthDailyMetrics({
      range: {
        startDate: "2026-06-04",
        endDate: "2026-06-04",
        endExclusiveDate: "2026-06-05",
      },
      sourceResults: [
        okResult("sleep", [
          {
            sleep: {
              interval: {
                startTime: "2026-06-03T15:00:00Z",
                endTime: "2026-06-03T20:38:00Z",
                endUtcOffset: "32400s",
              },
              stages: [
                {
                  type: "LIGHT",
                  startTime: "2026-06-03T15:00:00Z",
                  endTime: "2026-06-03T15:30:00Z",
                },
                {
                  type: "DEEP",
                  startTime: "2026-06-03T15:30:00Z",
                  endTime: "2026-06-03T16:00:00Z",
                },
                {
                  type: "DEEP",
                  startTime: "2026-06-03T16:00:00Z",
                  endTime: "2026-06-03T16:15:00Z",
                },
                {
                  type: "AWAKE",
                  startTime: "2026-06-03T16:15:00Z",
                  endTime: "2026-06-03T16:20:00Z",
                },
              ],
            },
          },
        ]),
      ],
    });

    expect(result[0]).toEqual({
      date: "2026-06-04",
      stepCount: null,
      sleepMinutes: 75,
      deepSleepMinutes: 45,
      sleepBedAt: "2026-06-03T15:00:00.000Z",
      sleepWakeAt: "2026-06-03T20:38:00.000Z",
      hrvMs: null,
      rhrBpm: null,
    });
  });

  it("同じ起床日の複数睡眠セッションは最小開始時刻と最大終了時刻を保存する", () => {
    const result = normalizeGoogleHealthDailyMetrics({
      range: {
        startDate: "2026-06-04",
        endDate: "2026-06-04",
        endExclusiveDate: "2026-06-05",
      },
      sourceResults: [
        okResult("sleep", [
          {
            sleep: {
              interval: {
                startTime: "2026-06-03T18:00:00Z",
                endTime: "2026-06-03T20:00:00Z",
                endUtcOffset: "32400s",
              },
              summary: { minutesAsleep: "120" },
            },
          },
          {
            sleep: {
              interval: {
                startTime: "2026-06-03T15:00:00Z",
                endTime: "2026-06-03T16:00:00Z",
                endUtcOffset: "32400s",
              },
              summary: { minutesAsleep: "60" },
            },
          },
        ]),
      ],
    });

    expect(result[0]).toEqual({
      date: "2026-06-04",
      stepCount: null,
      sleepMinutes: 180,
      deepSleepMinutes: null,
      sleepBedAt: "2026-06-03T15:00:00.000Z",
      sleepWakeAt: "2026-06-03T20:00:00.000Z",
      hrvMs: null,
      rhrBpm: null,
    });
  });
});

describe("睡眠セッションの重複", () => {
  const january = { startDate: "2026-01-02", endDate: "2026-01-05", endExclusiveDate: "2026-01-06" };
  const night = {
    interval: { startTime: "2026-01-01T14:20:00Z", endTime: "2026-01-01T22:00:00Z", endUtcOffset: "32400s" },
    summary: { minutesAsleep: "460", stagesSummary: [{ type: "DEEP", minutes: "75" }] },
  };
  const nap = {
    interval: { startTime: "2026-01-02T04:00:00Z", endTime: "2026-01-02T04:30:00Z", endUtcOffset: "32400s" },
    summary: { minutesAsleep: "30", stagesSummary: [{ type: "DEEP", minutes: "5" }] },
    metadata: { mainSleep: false },
  };

  it("別の取得元から同じ460分が別ページに届いても、睡眠と深睡眠を一度だけ集計する", async () => {
    const requests: URL[] = [];
    const fetchImpl = async (input: string) => {
      const url = new URL(input);
      if (!url.pathname.includes("/sleep/")) return Response.json({});
      requests.push(url);
      if (!url.searchParams.has("pageToken")) {
        return Response.json({ dataPoints: [{ dataPointName: "device-a", sleep: night }], nextPageToken: "second" });
      }
      const interval = { ...night.interval, endTime: "2026-01-02T07:00:00+09:00" };
      return Response.json({ dataPoints: [{ dataPointName: "device-b", sleep: { ...night, interval } }] });
    };
    const result = await fetchGoogleHealthDailyMetrics({ range: january, accessToken: "test", fetchImpl });
    expect(result.dailyMetrics[0]).toMatchObject({
      date: "2026-01-02", sleepMinutes: 460, deepSleepMinutes: 75,
      sleepBedAt: "2026-01-01T14:20:00.000Z", sleepWakeAt: "2026-01-01T22:00:00.000Z",
    });
    expect(requests.map(url => url.searchParams.get("pageToken"))).toEqual([null, "second"]);
    for (const url of requests) expect(url.pathname).toBe("/v4/users/me/dataTypes/sleep/dataPoints:reconcile");
  });

  it.each([false, true])("部分重複は主睡眠の計測値を保ち、別の昼寝を残す（逆順 %s）", (reverse) => {
    const overlap = {
      interval: { ...night.interval, startTime: "2026-01-01T14:00:00Z", endTime: "2026-01-01T21:55:00Z" },
      summary: { minutesAsleep: "470", stagesSummary: [{ type: "DEEP", minutes: "90" }] },
    };
    const points = [{ sleep: overlap }, { sleep: nap }, { sleep: { ...night, metadata: { mainSleep: true } } }];
    const rows = normalizeGoogleHealthDailyMetrics({
      range: january, sourceResults: [okResult("sleep", reverse ? points.reverse() : points)],
    });
    expect(rows[0]).toMatchObject({
      date: "2026-01-02", sleepMinutes: 490, deepSleepMinutes: 80,
      sleepBedAt: "2026-01-01T14:20:00.000Z", sleepWakeAt: "2026-01-02T04:30:00.000Z",
    });
  });

  it("主睡眠の指定がない場合も、重なった記録から1件だけを使う", () => {
    const partial = {
      interval: { ...night.interval, startTime: "2026-01-01T18:00:00Z", endTime: "2026-01-01T23:00:00Z" },
      summary: { minutesAsleep: "280", stagesSummary: [{ type: "DEEP", minutes: "90" }] },
    };
    const rows = normalizeGoogleHealthDailyMetrics({
      range: january, sourceResults: [okResult("sleep", [{ sleep: partial }, { sleep: night }])],
    });
    expect(rows[0]).toMatchObject({ sleepMinutes: 460, deepSleepMinutes: 75, sleepWakeAt: "2026-01-01T22:00:00.000Z" });
  });

  it("同じ区間で同順位の深睡眠が食い違う場合は保存候補を返さない", () => {
    const other = { ...night, summary: { minutesAsleep: "460", stagesSummary: [{ type: "DEEP", minutes: "90" }] } };
    const rows = normalizeGoogleHealthDailyMetrics({
      range: january, sourceResults: [okResult("sleep", [{ sleep: night }, { sleep: other }])],
    });
    expect(rows).toEqual([]);
  });

  it("終了と開始が接するセッションは別々に集計する", () => {
    const interval = { ...nap.interval, startTime: night.interval.endTime, endTime: "2026-01-01T22:30:00Z" };
    const rows = normalizeGoogleHealthDailyMetrics({
      range: january, sourceResults: [okResult("sleep", [{ sleep: night }, { sleep: { ...nap, interval } }])],
    });
    expect(rows[0]).toMatchObject({ sleepMinutes: 490, deepSleepMinutes: 80, sleepWakeAt: "2026-01-01T22:30:00.000Z" });
  });
});

describe("睡眠の起床日と取得期間", () => {
  const january = { startDate: "2026-01-02", endDate: "2026-01-05", endExclusiveDate: "2026-01-06" };
  const endTime = "2026-01-01T22:00:00Z";
  const civilEndTime = { date: { year: 2026, month: 1, day: 2 }, time: { hours: 7 } };

  it.each([
    ["現地日付のみ", { civilEndTime }, "2026-01-02"],
    ["現地日付を優先", { civilEndTime, endUtcOffset: "0s" }, "2026-01-02"],
    ["終了時の時差で翌日", { endUtcOffset: "32400s" }, "2026-01-02"],
    ["実在しない現地日付は時差で補う", {
      civilEndTime: { date: { year: 2026, month: 2, day: 30 } }, endUtcOffset: "32400s",
    }, "2026-01-02"],
    ["初日の午前0時", { endTime: "2026-01-02T00:00:00Z", endUtcOffset: "0s" }, "2026-01-02"],
    ["負の時差で前日に戻る", { endTime: "2026-01-06T01:00:00Z", endUtcOffset: "-18000s" }, "2026-01-05"],
    ["末日の最後の秒", { endTime: "2026-01-05T14:59:59Z", endUtcOffset: "32400s" }, "2026-01-05"],
    ["初日の直前", { endTime: "2026-01-01T14:59:59Z", endUtcOffset: "32400s" }, null],
    ["末日の翌日午前0時", { endTime: "2026-01-05T15:00:00Z", endUtcOffset: "32400s" }, null],
  ] as const)("%s", (_, fields, expectedDate) => {
    const interval = { endTime, ...fields };
    const startTime = new Date(Date.parse(interval.endTime) - 460 * 60_000).toISOString();
    const result = normalizeGoogleHealthDailyMetrics({
      range: january,
      sourceResults: [okResult("sleep", [{ sleep: {
        interval: { startTime, startUtcOffset: "32400s", ...interval },
        summary: { minutesAsleep: "460" },
      } }])],
    });
    expect(result.map(row => row.date)).toEqual(["2026-01-02", "2026-01-03", "2026-01-04", "2026-01-05"]);
    const recorded = result.filter(row => row.sleepMinutes !== null);
    if (expectedDate === null) {
      expect(recorded).toEqual([]);
    } else {
      expect(recorded).toMatchObject([{
        date: expectedDate, sleepMinutes: 460, sleepBedAt: startTime, sleepWakeAt: new Date(interval.endTime).toISOString(),
      }]);
    }
  });
});

describe("Google Health ページ上限", () => {
  const point = { civilStartTime: { date: { year: 2026, month: 6, day: 2 } }, steps: { count: "100" } };

  it.each(["reconcile", "dailyRollUp", "listFallback", "sleep", "daily-heart-rate-variability", "daily-resting-heart-rate", "weight"])(
    "%s に続きがある場合、部分値や空日の保存候補を返さない", async (target) => {
      let requests = 0;
      const fetchImpl = async (input: string) => {
        const url = new URL(input);
        const isSteps = url.pathname.includes("/steps/");
        const path = isSteps ? url.pathname.split(":")[1] ?? "listFallback" : url.pathname.split("/").at(-2);
        if (target === path) {
          requests++;
          return Response.json({ dataPoints: [point], rollupDataPoints: [point], nextPageToken: "more" });
        }
        if (isSteps && (target === "dailyRollUp" || target === "listFallback")) {
          return Response.json({ error: { message: "unsupported" } }, { status: 400 });
        }
        return Response.json({ dataPoints: [] });
      };
      const result = await fetchGoogleHealthDailyMetrics({ range, accessToken: "test", fetchImpl });
      expect(requests).toBe(target === "dailyRollUp" ? 1 : 5);
      expect(result.dailyMetrics).toEqual([]);
      expect(result.weightMetrics).toEqual({ metrics: [], skipped: [] });
      const failed = [result.stepsResult, result.weightResult, ...result.sourceResults].filter(r => !r.ok);
      expect(failed).toMatchObject([{ ok: false, incomplete: true }]);
      expect(JSON.stringify(failed)).not.toContain("more");
    },
  );

  it("5ページ目で完了し、再試行でも前回分を重複加算しない", async () => {
    const fetchImpl = async (input: string) => {
      const url = new URL(input);
      if (!url.pathname.endsWith("/steps/dataPoints:reconcile")) return Response.json({});
      const page = Number(url.searchParams.get("pageToken") ?? 1);
      return Response.json({ dataPoints: [point], nextPageToken: page < 5 ? String(page + 1) : "" });
    };
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = await fetchGoogleHealthDailyMetrics({ range, accessToken: "test", fetchImpl });
      expect(result.stepsResult).toMatchObject({ ok: true, pageCount: 5, nextPageToken: null });
      expect(result.dailyMetrics.map(row => row.stepCount)).toEqual([500, null, null]);
    }
  });
});
