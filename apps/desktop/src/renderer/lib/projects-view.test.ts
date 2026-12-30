import type { Project } from "@exegol/shared";
import { describe, expect, it } from "vitest";
import { ANY_GROUP, NO_GROUP, type ProjectsViewQuery, viewProjects } from "./projects-view";

const mk = (id: string, name: string, lastOpenedAt: number, groupId: string | null = null) =>
  ({ id, name, path: `/code/${name}`, lastOpenedAt, groupId }) as Project;

const projects = [
  mk("a", "zeta", 10, "g1"),
  mk("b", "Alpha", 30),
  mk("c", "beta", 20, "g1"),
  mk("d", "gamma", 5, "g2"),
];
const facts = {
  live: new Set(["a", "d"]),
  suspended: new Set<string>(),
  attention: new Set<string>(),
};
const base: ProjectsViewQuery = { query: "", filter: "all", group: ANY_GROUP, sort: "default" };
const ids = (over: Partial<ProjectsViewQuery>) =>
  viewProjects(projects, { ...base, ...over }, facts).map((p) => p.id);

describe("viewProjects", () => {
  it("keeps the incoming order by default and does not mutate the input", () => {
    expect(ids({})).toEqual(["a", "b", "c", "d"]);
    expect(projects.map((p) => p.id)).toEqual(["a", "b", "c", "d"]);
  });

  it("sorts by last active, newest first", () => {
    expect(ids({ sort: "recent" })).toEqual(["b", "c", "a", "d"]);
  });

  it("sorts by name ignoring case", () => {
    expect(ids({ sort: "name" })).toEqual(["b", "c", "d", "a"]);
  });

  it("filters by live agents and by group", () => {
    expect(ids({ filter: "live" })).toEqual(["a", "d"]);
    expect(ids({ group: "g1" })).toEqual(["a", "c"]);
    expect(ids({ group: NO_GROUP })).toEqual(["b"]);
  });

  it("combines search, filter, group and sort", () => {
    expect(ids({ filter: "live", group: "g1" })).toEqual(["a"]);
    expect(ids({ query: "a", sort: "name" })).toEqual(["b", "c", "d", "a"]);
    expect(ids({ query: "a", filter: "live", sort: "name" })).toEqual(["d", "a"]);
    expect(ids({ query: "nothing" })).toEqual([]);
  });
});
