import { describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DriverStops } from "@/components/driver/DriverStops";
import { ComplaintsDesk } from "@/components/desk/ComplaintsDesk";
import { AlumniDesk } from "@/components/alumni/AlumniDesk";

const trip = { id: "t", routeCode: "R-4", direction: "pickup" as const, lastStopId: null, stops: [{ id: "a", name: "Gate", order: 1, waiting: 3 }, { id: "b", name: "Chowk", order: 2, waiting: 2 }, { id: "c", name: "Road", order: 3, waiting: 9 }] };

describe("driver screen", () => {
  it("shows the next stop, how many families will be told (this stop and the one after), and a hold button", () => {
    const html = renderToStaticMarkup(h(DriverStops, { trip }));
    expect(html).toContain("Gate");
    expect(html).toContain("Will notify 5 children&#x27;s families");
    expect(html).toContain("Hold: reached stop");
    expect(html).toContain("दबाए रखें");
  });
  it("starts after the last stop that was reached, and says so when all are done", () => {
    expect(renderToStaticMarkup(h(DriverStops, { trip: { ...trip, lastStopId: "a" } }))).toContain("Chowk");
    expect(renderToStaticMarkup(h(DriverStops, { trip: { ...trip, lastStopId: "c" } }))).toContain("All stops done");
  });
  it("night mode is a data attribute, not an inline style", () => {
    const html = renderToStaticMarkup(h(DriverStops, { trip, initialNight: true }));
    expect(html).toContain('data-night="1"');
    expect(html).not.toMatch(/\sstyle=/);
  });
});

describe("office screens render without inline styles", () => {
  it.each([["complaints", ComplaintsDesk], ["alumni", AlumniDesk]] as const)("%s desk", (_n, C) => {
    const html = renderToStaticMarkup(h(C as never));
    expect(html).not.toMatch(/\sstyle=/);
    expect(html).toContain("<main");
  });
});
