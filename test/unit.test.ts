import { describe, expect, it } from "vitest";
import { countyOk, inCounty, normalizeAddress } from "../src/geocode";
import { bodyMatches, to24h } from "../src/sources/legistar";
import { urlFor } from "../src/sources/pdfPattern";
import { worthAnalyzing } from "../src/summarize";
import { formatMeetingTime, milesBetween, slugify } from "../src/util";

describe("legistar helpers", () => {
  it("converts times", () => {
    expect(to24h("6:30 PM")).toBe("18:30:00");
    expect(to24h("12:00 PM")).toBe("12:00:00");
    expect(to24h("12:15 AM")).toBe("00:15:00");
    expect(to24h("9:00 a.m.")).toBe("09:00:00");
    expect(to24h(null)).toBe("00:00:00");
  });
  it("matches bodies", () => {
    expect(bodyMatches("Contra Costa County Zoning Administrator", ["Zoning Administrator"])).toBe(true);
    expect(bodyMatches("Library Commission", ["Planning Commission"])).toBe(false);
  });
});

describe("pdf url patterns", () => {
  it("builds Antioch and Pittsburg urls", () => {
    expect(urlFor("https://x/PC/{MM}{DD}{YY}.pdf", 2025, 8, 20)).toBe("https://x/PC/082025.pdf");
    expect(urlFor("https://x/pc{M}{DD}{YY}.pdf", 2024, 8, 27)).toBe("https://x/pc82724.pdf");
  });
});

describe("addresses", () => {
  it("adds city and state when missing", () => {
    expect(normalizeAddress("1950 Parkside Dr", "Concord")).toBe("1950 Parkside Dr, Concord, CA");
    expect(normalizeAddress("123 Main St, Martinez, CA 94553")).toBe("123 Main St, Martinez, CA 94553");
    expect(normalizeAddress("200 Danville Blvd, Alamo")).toBe("200 Danville Blvd, Alamo, CA");
  });
  it("keeps matches inside the county", () => {
    expect(inCounty(37.9780, -122.0311)).toBe(true); // Concord
    expect(inCounty(37.7749, -122.4194)).toBe(false); // San Francisco
    expect(inCounty(37.8044, -122.2712)).toBe(false); // Oakland
    expect(inCounty(37.9358, -122.3477)).toBe(true); // Richmond
    expect(inCounty(37.7799, -121.978)).toBe(true); // San Ramon
    expect(countyOk("06013", 0, 0)).toBe(true);
    expect(countyOk("06001", 37.9, -122.0)).toBe(false);
  });
});

describe("item filter", () => {
  it("skips procedural items", () => {
    expect(worthAnalyzing("Planning Commission", "Roll Call")).toBe(false);
    expect(worthAnalyzing("Planning Commission", "Approval of Minutes")).toBe(false);
  });
  it("keeps planning items and land-use items at other bodies", () => {
    expect(worthAnalyzing("Planning Commission", "Smith residence addition")).toBe(true);
    expect(worthAnalyzing("Board of Supervisors", "HEARING on appeal of a land use permit for 12 homes, APN 123-456-789")).toBe(true);
    expect(worthAnalyzing("Board of Supervisors", "ACCEPT the library annual report")).toBe(false);
  });
});

describe("util", () => {
  it("formats times", () => {
    expect(formatMeetingTime("2027-01-13T18:30:00")).toBe("Wednesday, January 13, 2027, 6:30 PM");
    expect(formatMeetingTime("2027-01-13T00:00:00")).toBe("Wednesday, January 13, 2027");
  });
  it("measures miles", () => {
    expect(milesBetween(37.978, -122.031, 37.978, -122.031)).toBe(0);
    const d = milesBetween(37.978, -122.031, 37.9925, -122.031);
    expect(d).toBeGreaterThan(0.9);
    expect(d).toBeLessThan(1.1);
  });
  it("slugifies", () => {
    expect(slugify("Hearing: 12 homes at 1950 Parkside Dr.")).toBe("hearing-12-homes-at-1950-parkside-dr");
  });
});

import { field, htmlToText, isContraCosta } from "../src/sources/ceqanet";
describe("ceqanet parsing", () => {
  const html = `<dl><dt>Document Title</dt><dd>Willow Pass Campus Acquisition</dd><dt>Posted</dt><dd>6/25/2026</dd></dl>
  <h3>Location</h3><dl><dt>Cities</dt><dd>Concord</dd><dt>Counties</dt><dd>Contra Costa</dd></dl>`;
  it("reads fields", () => {
    const t = htmlToText(html);
    expect(field(t, "Document Title")).toBe("Willow Pass Campus Acquisition");
    expect(field(t, "Cities")).toBe("Concord");
    expect(isContraCosta(t)).toBe(true);
    expect(isContraCosta(htmlToText(html.replace("Contra Costa", "Alameda")))).toBe(false);
  });
});

import { findDate, parseRss } from "../src/sources/rss";
describe("rss agendas", () => {
  it("parses feeds and dates", () => {
    const xml = `<rss><channel><item><title><![CDATA[Planning Commission - January 13, 2027]]></title><link>https://x.gov/AgendaCenter/ViewFile/Agenda/_01132027-123</link></item></channel></rss>`;
    const e = parseRss(xml);
    expect(e).toHaveLength(1);
    expect(findDate(e[0].title)).toBe("2027-01-13");
    expect(findDate("x", "https://x.gov/AgendaCenter/ViewFile/Agenda/_01132027-123")).toBe("2027-01-13");
    expect(findDate("Meeting 1/5/2027")).toBe("2027-01-05");
  });
});

import { mayEmail } from "../src/email";
describe("email switches", () => {
  const base = { RESEND_API_KEY: "k", MAILING_ADDRESS: "PO Box 1, Concord, CA" } as any;
  it("sends to nobody when off or without a mailing address", () => {
    expect(mayEmail({ ...base, SEND_EMAILS: "false" }, "a@b.co")).toBe(false);
    expect(mayEmail({ ...base, SEND_EMAILS: "true", MAILING_ADDRESS: "" }, "a@b.co")).toBe(false);
  });
  it("test mode works without a mailing address", () => {
    expect(mayEmail({ RESEND_API_KEY: "k", SEND_EMAILS: "test", TEST_EMAILS: "me@x.com" } as any, "me@x.com")).toBe(true);
  });
  it("sends only to test addresses in test mode", () => {
    const env = { ...base, SEND_EMAILS: "test", TEST_EMAILS: "me@x.com, you@y.com" };
    expect(mayEmail(env, "Me@X.com")).toBe(true);
    expect(mayEmail(env, "other@z.com")).toBe(false);
  });
  it("sends to everyone when live", () => {
    expect(mayEmail({ ...base, SEND_EMAILS: "true" }, "other@z.com")).toBe(true);
  });
});

import { agendaLinks, bodyFor, isPlanningNotice, jurisdictionFor } from "../src/inbound";
describe("agenda notice emails", () => {
  it("knows city senders and vendor senders by their text", () => {
    expect(jurisdictionFor("clerk@elcerrito.gov", "", "")).toBe("el-cerrito");
    expect(jurisdictionFor("noreply@notify.cityoforinda.gov", "", "")).toBe("orinda");
    expect(jurisdictionFor("noreply@civicclerk.com", "City of Walnut Creek: Planning Commission agenda", "")).toBe("walnut-creek");
    expect(jurisdictionFor("spam@example.com", "Planning Commission", "Orinda")).toBeNull();
    expect(jurisdictionFor("x@evilelcerrito.gov", "", "")).toBeNull();
    expect(jurisdictionFor("casramon@public.govdelivery.com", "City of San Ramon: Planning Commission Agenda", "")).toBe("san-ramon");
    expect(jurisdictionFor("listserv@civicplus.com", "City of Lafayette, CA: Planning Commission", "")).toBe("lafayette");
    expect(jurisdictionFor("noreply@escribemeetings.com", "Planning Commission Meetings", "City of Orinda")).toBe("orinda");
  });
  it("finds planning bodies, and councils only for land use", () => {
    expect(bodyFor("Planning Commission Regular Meeting - January 13, 2027", "")).toBe("Planning Commission");
    expect(bodyFor("City Council agenda", "Public hearing: rezoning of 12 acres")).toBe("City Council");
    expect(bodyFor("City Council agenda", "Proclamations and budget")).toBeNull();
    expect(bodyFor("Architectural Review Board Agenda", "")).toBe("Architectural Review Board");
    expect(bodyFor("Lafayette, CA: Design Review Commission Meeting", "")).toBe("Design Review Commission");
  });
  it("pulls agenda links", () => {
    expect(agendaLinks('<a href="https://x.gov/AgendaCenter/ViewFile/Agenda/_01132027-1">Agenda</a> <a href="https://x.gov/news">news</a>', "")).toEqual(["https://x.gov/AgendaCenter/ViewFile/Agenda/_01132027-1"]);
  });
});

import { parseOnBase } from "../src/sources/onbase";
import { findDate as findDate2 } from "../src/sources/rss";

describe("backfill readers", () => {
  it("reads Concord's OnBase meeting list", () => {
    const html = `<tr><td>Regular Meeting</td><td>Planning Commission</td><td>12/16/2026 6:30:00 PM</td><td>
<a href="/OnBaseAgendaOnline/Meetings/ViewMeeting?id=1384&amp;doctype=1">Agenda</a>
<a href="/OnBaseAgendaOnline/Documents/DownloadFile/Regular_Meeting_1384_Agenda_12_16_2026_6_30_00_PM.pdf?documentType=1&amp;meetingId=1384">PDF</a>
<a href="/OnBaseAgendaOnline/Documents/DownloadFile/Regular_Meeting_1384_Agenda_Packet_12_16_2026_6_30_00_PM.pdf?documentType=5&amp;meetingId=1384&amp;isAttachment=True">Packet</a></td></tr>
<tr><td>Regular Meeting</td><td>Planning Commission</td><td>10/21/2026 6:30:00 PM</td><td>
<a href="/OnBaseAgendaOnline/Documents/DownloadFile/Regular_Meeting_1382_Agenda_10_21_2026_6_30_00_PM.pdf?documentType=1&amp;meetingId=1382">PDF</a></td></tr>
<tr><td>Regular Meeting - Cancelled</td><td>Planning Commission</td><td>11/4/2026 6:30:00 PM</td><td></td></tr>`;
    const rows = parseOnBase(html, "https://stream2.ci.concord.ca.us");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({
      meetingId: "1384", date: "2026-12-16", time: "18:30",
      url: "https://stream2.ci.concord.ca.us/OnBaseAgendaOnline/Documents/DownloadFile/Regular_Meeting_1384_Agenda_12_16_2026_6_30_00_PM.pdf?documentType=1&meetingId=1384",
    });
    expect(rows[1].date).toBe("2026-10-21");
  });

  it("reads short month names in Granicus titles", () => {
    expect(findDate2("Planning Commission - Regular Meeting - Nov 24, 2026")).toBe("2026-11-24");
    expect(findDate2("Design Review Board - Regular Meeting - Sept 3, 2026")).toBe("2026-09-03");
    expect(findDate2("Planning Commission on December 2, 2026")).toBe("2026-12-02");
  });
});

describe("planning notices", () => {
  it("treats pipeline reports as notices and leaves other news alone", () => {
    expect(jurisdictionFor("walnutcreek@public.govdelivery.com", "City of Walnut Creek: Project Pipeline Report", "")).toBe("walnut-creek");
    expect(bodyFor("Project Pipeline Report - December 2026", "")).toBeNull();
    expect(isPlanningNotice("Project Pipeline Report - December 2026", "")).toBe(true);
    expect(isPlanningNotice("Holiday tree collection", "Put your tree at the curb")).toBe(false);
  });
});

describe("readable item addresses", () => {
  it("leads with the street and what's proposed", async () => {
    const { readableSlug } = await import("../src/pipeline");
    expect(readableSlug("concord", "2027-01-13", "48 townhomes on a vacant lot", '["2350 Clayton Rd, Concord, CA"]', "PUBLIC HEARING", "legistar:concord:123:9876"))
      .toBe("concord/2350-clayton-rd-48-townhomes-on-a-vacant-lot-2027-01-13-9876");
    expect(readableSlug("orinda", "2026-12-01", null, null, "Design Review DR-25-14", "x:5.a")).toBe("orinda/design-review-dr-25-14-2026-12-01-5a");
  });
});

describe("accuracy guards", () => {
  it("reads the lead agency line, not the sentence that mentions it", async () => {
    const { field } = await import("../src/sources/ceqanet");
    const t = "Please contact the Lead Agency at the contact information listed above.\nLead Agency\nCity of Richmond\nDocument Type\nNOE - Notice of Exemption";
    expect(field(t, "Lead Agency")).toBe("City of Richmond");
    expect(field("Questions? Reach the Lead Agency at the contact information listed above for Accessibility Site help", "Lead Agency")).toBeUndefined();
  });
  it("flags names and numbers the source never mentions", async () => {
    const { unsupportedClaims } = await import("../src/summarize");
    const src = "Conversion of a church hall at 360 Central Ave into a school for 120 students. Notice of Exemption.";
    expect(unsupportedClaims("A church hall at 360 Central Ave becomes a school for 120 students.", src)).toEqual([]);
    expect(unsupportedClaims("Pittsburg First church converts its hall at 360 Central Ave for 150 students.", src)).toEqual(expect.arrayContaining(["150", "Pittsburg", "First"]));
  });
});
