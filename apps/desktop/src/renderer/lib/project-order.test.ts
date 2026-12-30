import type { Project } from "@exegol/shared";
import { describe, expect, it } from "vitest";
import type { ShortcutDigit } from "../stores/shortcuts";
import { autoOrderProjects, groupedOrder } from "./project-order";

const p = (id: string, name: string) => ({ id, name }) as Project;

describe("autoOrderProjects", () => {
  it("Cmd+n in key order, then the live ones, then the rest, each alphabetical", () => {
    const projects = [
      p("z", "zeta"),
      p("t", "Tasky"),
      p("e", "exegol"),
      p("o", "Orbital"),
      p("a", "argos"),
      p("y", "yutu"),
    ];
    const shortcuts = new Map<string, ShortcutDigit>([
      ["y", "0"],
      ["t", "3"],
      ["e", "2"],
    ]);
    const order = autoOrderProjects(projects, shortcuts, new Set(["o", "z"])).map((x) => x.id);
    expect(order).toEqual(["e", "t", "y", "o", "z", "a"]);
  });
});

describe("groupedOrder", () => {
  it("lists each group in its order, then the ungrouped, keeping the order inside", () => {
    const inGroup = (id: string, groupId: string | null) => ({ id, groupId }) as Project;
    const projects = [
      inGroup("loose", null),
      inGroup("b1", "b"),
      inGroup("a1", "a"),
      inGroup("b2", "b"),
    ];
    const order = groupedOrder(projects, [{ id: "a" }, { id: "b" }]).map((x) => x.id);
    expect(order).toEqual(["a1", "b1", "b2", "loose"]);
    expect(groupedOrder(projects, [])).toEqual(projects);
  });
});
