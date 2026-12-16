import { describe, expect, it } from "vitest";
import { passesFilter } from "./project-filter";

const facts = {
  live: new Set(["a", "b"]),
  suspended: new Set(["b", "c"]),
  attention: new Set(["a"]),
};
const pass = (filter: Parameters<typeof passesFilter>[1]) =>
  ["a", "b", "c", "d"].filter((id) => passesFilter(id, filter, facts));

describe("passesFilter", () => {
  it("keeps the projects each filter names", () => {
    expect(pass("all")).toEqual(["a", "b", "c", "d"]);
    expect(pass("live")).toEqual(["a", "b"]);
    expect(pass("suspended")).toEqual(["b", "c"]);
    expect(pass("attention")).toEqual(["a"]);
  });

  it("counts a project as quiet only with nothing live and nothing suspended", () => {
    expect(pass("quiet")).toEqual(["d"]);
  });
});
