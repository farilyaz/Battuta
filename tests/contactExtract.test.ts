import { describe, expect, it } from "vitest";
import { extractContactsFromPages } from "../src/research/contactExtract.js";
import { PublicPage } from "../src/scrape/publicPage.js";

describe("contact extraction", () => {
  it("extracts public emails, phones, contact forms, and profiles", () => {
    const page: PublicPage = {
      url: "https://example.com/contact",
      finalUrl: "https://example.com/contact",
      title: "Contact",
      text:
        "Email sales@example.com or call +91 98765 43210. Glued text sales@example.comcompanyabout should be cleaned.",
      links: [
        { href: "https://example.com/contact-us", text: "Contact us" },
        { href: "mailto:founder@example.com?subject=Hi", text: "Email founder" },
        { href: "https://linkedin.com/in/founder", text: "Founder" }
      ]
    };

    const contacts = extractContactsFromPages([page]);
    expect(contacts.emails.map((email) => email.value)).toEqual([
      "sales@example.com",
      "founder@example.com"
    ]);
    expect(contacts.phones[0]?.value).toContain("+91");
    expect(contacts.contact_forms[0]?.value).toContain("contact-us");
    expect(contacts.profiles[0]?.value).toContain("linkedin.com/in/founder");
  });
});
