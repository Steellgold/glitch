import { parseCourseRequest } from "./request";
import { describe, expect, it } from "vitest";

describe("parseCourseRequest", () => {
  it("reads a request without a subject", () => {
    expect(parseCourseRequest("<@123> fais-moi un cours 2")).toEqual({ subject: undefined });
  });
  it("reads the subject of a request", () => {
    expect(parseCourseRequest("<@123> pourrais-je avoir un cours de géographie, monsieur le professeur ?")).toEqual({ subject: "géographie" });
    expect(parseCourseRequest("tu peux me donner un cours sur les volcans s'il te plait")).toEqual({ subject: "les volcans" });
  });
  it("ignores other messages", () => {
    expect(parseCourseRequest("c'est quoi le cours de tout à l'heure ?")).toBeUndefined();
    expect(parseCourseRequest("salut")).toBeUndefined();
  });
});
