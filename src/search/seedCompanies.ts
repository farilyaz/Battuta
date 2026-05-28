import { ProspectRow } from "../data/schema.js";
import { companyNameFromDomain } from "../util/domain.js";
import { newId, nowIso } from "../util/id.js";

export type SeedCompany = {
  company_name: string;
  domain: string;
  sector: string;
  location: string;
};

export const seedCompanies: SeedCompany[] = [
  { company_name: "Freshworks", domain: "freshworks.com", sector: "SaaS", location: "India" },
  { company_name: "Zoho", domain: "zoho.com", sector: "SaaS", location: "India" },
  { company_name: "Razorpay", domain: "razorpay.com", sector: "Fintech", location: "India" },
  { company_name: "Chargebee", domain: "chargebee.com", sector: "SaaS", location: "India" },
  { company_name: "Postman", domain: "postman.com", sector: "Developer tools", location: "India" },
  { company_name: "BrowserStack", domain: "browserstack.com", sector: "Developer tools", location: "India" },
  { company_name: "Hasura", domain: "hasura.io", sector: "Developer tools", location: "India" },
  { company_name: "Zerodha", domain: "zerodha.com", sector: "Fintech", location: "India" },
  { company_name: "Groww", domain: "groww.in", sector: "Fintech", location: "India" },
  { company_name: "CRED", domain: "cred.club", sector: "Fintech", location: "India" },
  { company_name: "Meesho", domain: "meesho.com", sector: "Commerce", location: "India" },
  { company_name: "Swiggy", domain: "swiggy.com", sector: "Logistics", location: "India" },
  { company_name: "Zepto", domain: "zepto.com", sector: "Commerce", location: "India" },
  { company_name: "Zomato", domain: "zomato.com", sector: "Commerce", location: "India" },
  { company_name: "Urban Company", domain: "urbancompany.com", sector: "Marketplace", location: "India" },
  { company_name: "Udaan", domain: "udaan.com", sector: "B2B commerce", location: "India" },
  { company_name: "OfBusiness", domain: "ofbusiness.com", sector: "Industrial commerce", location: "India" },
  { company_name: "Moglix", domain: "moglix.com", sector: "Industrial commerce", location: "India" },
  { company_name: "Infra.Market", domain: "infra.market", sector: "Industrial commerce", location: "India" },
  { company_name: "Lenskart", domain: "lenskart.com", sector: "Retail", location: "India" },
  { company_name: "PharmEasy", domain: "pharmeasy.in", sector: "Healthtech", location: "India" },
  { company_name: "Tata 1mg", domain: "1mg.com", sector: "Healthtech", location: "India" },
  { company_name: "Dream11", domain: "dream11.com", sector: "Consumer tech", location: "India" },
  { company_name: "Flipkart", domain: "flipkart.com", sector: "Commerce", location: "India" },
  { company_name: "Myntra", domain: "myntra.com", sector: "Commerce", location: "India" },
  { company_name: "Ixigo", domain: "ixigo.com", sector: "Travel tech", location: "India" },
  { company_name: "MakeMyTrip", domain: "makemytrip.com", sector: "Travel tech", location: "India" },
  { company_name: "Cleartrip", domain: "cleartrip.com", sector: "Travel tech", location: "India" },
  { company_name: "Policybazaar", domain: "policybazaar.com", sector: "Insurtech", location: "India" },
  { company_name: "Acko", domain: "acko.com", sector: "Insurtech", location: "India" },
  { company_name: "Digit Insurance", domain: "godigit.com", sector: "Insurtech", location: "India" },
  { company_name: "Pine Labs", domain: "pinelabs.com", sector: "Fintech", location: "India" },
  { company_name: "Paytm", domain: "paytm.com", sector: "Fintech", location: "India" },
  { company_name: "PhonePe", domain: "phonepe.com", sector: "Fintech", location: "India" },
  { company_name: "BharatPe", domain: "bharatpe.com", sector: "Fintech", location: "India" },
  { company_name: "Cashfree Payments", domain: "cashfree.com", sector: "Fintech", location: "India" },
  { company_name: "Juspay", domain: "juspay.in", sector: "Fintech", location: "India" },
  { company_name: "Perfios", domain: "perfios.com", sector: "Fintech", location: "India" },
  { company_name: "Setu", domain: "setu.co", sector: "Fintech", location: "India" },
  { company_name: "Smallcase", domain: "smallcase.com", sector: "Fintech", location: "India" },
  { company_name: "Unicommerce", domain: "unicommerce.com", sector: "SaaS", location: "India" },
  { company_name: "Delhivery", domain: "delhivery.com", sector: "Logistics", location: "India" },
  { company_name: "Shiprocket", domain: "shiprocket.in", sector: "Logistics", location: "India" },
  { company_name: "Porter", domain: "porter.in", sector: "Logistics", location: "India" },
  { company_name: "BlackBuck", domain: "blackbuck.com", sector: "Logistics", location: "India" },
  { company_name: "BluSmart", domain: "blusmart.in", sector: "Mobility", location: "India" },
  { company_name: "Ather Energy", domain: "atherenergy.com", sector: "Industrial", location: "India" },
  { company_name: "Ola Electric", domain: "olaelectric.com", sector: "Industrial", location: "India" },
  { company_name: "Tata Motors", domain: "tatamotors.com", sector: "Industrial", location: "India" },
  { company_name: "Mahindra", domain: "mahindra.com", sector: "Industrial", location: "India" },
  { company_name: "Reliance Retail", domain: "relianceretail.com", sector: "Retail", location: "India" },
  { company_name: "Nykaa", domain: "nykaa.com", sector: "Commerce", location: "India" },
  { company_name: "upGrad", domain: "upgrad.com", sector: "Edtech", location: "India" },
  { company_name: "Tally Solutions", domain: "tallysolutions.com", sector: "SaaS", location: "India" },
  { company_name: "Darwinbox", domain: "darwinbox.com", sector: "SaaS", location: "India" },
  { company_name: "LeadSquared", domain: "leadsquared.com", sector: "SaaS", location: "India" },
  { company_name: "Whatfix", domain: "whatfix.com", sector: "SaaS", location: "India" },
  { company_name: "MoEngage", domain: "moengage.com", sector: "SaaS", location: "India" },
  { company_name: "CleverTap", domain: "clevertap.com", sector: "SaaS", location: "India" },
  { company_name: "Gupshup", domain: "gupshup.io", sector: "SaaS", location: "India" },
  { company_name: "Haptik", domain: "haptik.ai", sector: "AI SaaS", location: "India" },
  { company_name: "Yellow.ai", domain: "yellow.ai", sector: "AI SaaS", location: "India" },
  { company_name: "Practo", domain: "practo.com", sector: "Healthtech", location: "India" },
  { company_name: "Innovaccer", domain: "innovaccer.com", sector: "Healthtech", location: "India" },
  { company_name: "Licious", domain: "licious.in", sector: "Commerce", location: "India" },
  { company_name: "Livspace", domain: "livspace.com", sector: "Marketplace", location: "India" },
  { company_name: "NoBroker", domain: "nobroker.in", sector: "Marketplace", location: "India" },
  { company_name: "Spinny", domain: "spinny.com", sector: "Marketplace", location: "India" },
  { company_name: "Cars24", domain: "cars24.com", sector: "Marketplace", location: "India" },
  { company_name: "Apollo 24/7", domain: "apollo247.com", sector: "Healthtech", location: "India" },
  { company_name: "Cult.fit", domain: "cult.fit", sector: "Consumer tech", location: "India" }
];

export function prospectFromSeed(seed: SeedCompany): ProspectRow {
  const companyName = seed.company_name || companyNameFromDomain(seed.domain);

  return {
    id: newId("prospect"),
    created_at: nowIso(),
    company_name: companyName,
    domain: seed.domain,
    website: `https://${seed.domain}`,
    source_url: `https://${seed.domain}`,
    source_title: `Seed prospect: ${companyName}`,
    source_snippet:
      "Built-in India prospect seed. Run enrich to verify current public evidence and contacts.",
    sector: seed.sector,
    location: seed.location,
    tech_team_evidence: "likely engineering/product team",
    estimated_tech_team_size: "10+",
    score: "65",
    score_reasons:
      "India seed; likely 10+ tech team; enrichment required for current pain evidence",
    status: "new"
  };
}
