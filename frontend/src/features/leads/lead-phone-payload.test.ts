import { describe, expect, it } from "vitest";
import { leadPhonePayload } from "./lead-phone-payload";

describe("leadPhonePayload (NEW-047)", () => {
  it("sends a mobile number that differs from the phone", () => {
    expect(leadPhonePayload({ phone: " 416-555-0100 ", mobileNo: " 647-555-0199 " })).toEqual({ phone: "416-555-0100", mobileNo: "647-555-0199" });
  });

  it("sends a cleared mobile as null so the API can fall back to the phone", () => {
    expect(leadPhonePayload({ phone: "416-555-0100", mobileNo: "" })).toEqual({ phone: "416-555-0100", mobileNo: null });
  });

  it("leaves the mobile out when the form did not include it", () => {
    expect(leadPhonePayload({ phone: "416-555-0100" })).toEqual({ phone: "416-555-0100" });
  });
});
