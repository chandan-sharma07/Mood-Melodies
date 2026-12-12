const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { computeCameraAccuracy } = require("../src/utils/analytics.utils");

describe("computeCameraAccuracy", () => {
  it("returns zeros when there are no camera events", () => {
    assert.deepEqual(computeCameraAccuracy(0, 0), {
      cameraEvents: 0,
      corrected: 0,
      correctedShare: 0,
    });
  });

  it("computes percentage rounded to 1 decimal place and clamps bounds", () => {
    assert.deepEqual(computeCameraAccuracy(20, 5), {
      cameraEvents: 20,
      corrected: 5,
      correctedShare: 25,
    });
    assert.deepEqual(computeCameraAccuracy(3, 1), {
      cameraEvents: 3,
      corrected: 1,
      correctedShare: 33.3,
    });
    assert.deepEqual(computeCameraAccuracy(4, 10), {
      cameraEvents: 4,
      corrected: 4,
      correctedShare: 100,
    });
  });
});
