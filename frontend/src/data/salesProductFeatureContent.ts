import { BriefcaseBusiness, FileCheck2, ReceiptText, Smartphone, Users2, type LucideIcon } from "lucide-react";

export type SalesProductFeatureSlug = "job-management" | "customer-crm" | "proposals" | "invoicing" | "mobile-app";

/** Real CRM screens, captured with sample data. Files live in frontend/public/product-screens. */
export interface SalesProductScreen {
  file: string;
  widths: number[];
  width: number;
  height: number;
  alt: string;
}

export interface SalesProductFeatureContent {
  slug: SalesProductFeatureSlug;
  title: string;
  shortTitle: string;
  eyebrow: string;
  description: string;
  /** Browser tab and search result title, under 60 characters. */
  metaTitle: string;
  /** Search result description, 140 to 155 characters. */
  metaDescription: string;
  heroSummary: string;
  icon: LucideIcon;
  color: "cyan" | "green" | "orange";
  bestFor: string;
  primaryCta: string;
  secondaryCta: string;
  featureBullets: string[];
  sections: Array<{
    title: string;
    description: string;
    points: string[];
  }>;
  outcomes: string[];
  screens: SalesProductScreen[];
  screenCaption: string;
}

export const salesProductFeaturePages: SalesProductFeatureContent[] = [
  {
    slug: "job-management",
    metaTitle: "Deal Tracking and Sales Pipeline CRM | ZODO Sales",
    metaDescription: "Track every deal by stage, value, close date and owner. See stage history, plan the next task and review your sales forecast in ZODO Sales CRM.",
    title: "Deals and Pipeline",
    shortTitle: "Pipeline",
    eyebrow: "Deals",
    description: "See every open deal, who owns it, what it is worth and what has to happen next.",
    heroSummary: "Move deals through your stages and see what each one needs next.",
    icon: BriefcaseBusiness,
    color: "green",
    bestFor: "Owners and sales leads who want to know where each deal stands without asking around.",
    primaryCta: "Start free trial",
    secondaryCta: "Talk to sales",
    featureBullets: ["Stages, values and close dates", "An owner for every deal", "Tasks and notes on the deal", "Forecast page on selected plans"],
    sections: [
      {
        title: "See where every deal stands",
        description: "Each deal has a stage, value, close date and owner. Stage changes are saved, so you can look back at how it moved.",
        points: ["Deal stages", "Stage change history", "Linked contacts and organizations"],
      },
      {
        title: "Know what to do next",
        description: "Add tasks and notes to the deal, so anyone who opens it can see what was agreed and what is still to do.",
        points: ["Tasks with due dates", "Notes on the deal", "Meetings and calendar"],
      },
      {
        title: "Look ahead, then close",
        description: "On selected plans, use the forecast page to review the deals you expect to close. Keep the proposal, contract and invoice linked to the deal.",
        points: ["Sales forecast", "Linked proposals and contracts", "Linked invoices"],
      },
    ],
    screens: [
      { file: "deals-blue", widths: [1600, 800], width: 1600, height: 1000, alt: "Deals screen with open deals in stages, their values, next steps and days left" },
    ],
    screenCaption: "The deals screen in blue, with sample data. You can change the colour in Settings.",
    outcomes: ["Review your pipeline with the current stage and value of each deal", "See the last activity on each deal", "See who owns the next step", "Check which deals are expected to close and when"],
  },
  {
    slug: "customer-crm",
    metaTitle: "Lead and Contact Management CRM | ZODO Sales",
    metaDescription: "Capture leads from web forms, webhooks and CSV files. Give each one an owner, keep its full history, and add AI Sales Rep follow-up on selected plans.",
    title: "Leads and Contacts",
    shortTitle: "Leads",
    eyebrow: "Leads and customers",
    description: "Collect leads from your website and files, give each one an owner and keep the full history in one place.",
    heroSummary: "Every lead, contact and organization has a record with its notes, tasks and activity.",
    icon: Users2,
    color: "cyan",
    bestFor: "Small and mid-sized teams that get leads from several places and want each one followed up.",
    primaryCta: "Start free trial",
    secondaryCta: "Book a CRM demo",
    featureBullets: ["Web forms, webhooks and CSV import", "Lead sources, statuses and owners", "Notes and activity timeline", "AI Sales Rep on selected plans"],
    sections: [
      {
        title: "Get every lead into one list",
        description: "Build a web form without code and share it or embed it on your site. You can also send leads in by webhook, import a CSV file or add them by hand.",
        points: ["No-code web forms", "CSV import with a review step", "Lead source on each record"],
      },
      {
        title: "Let the AI Sales Rep follow up",
        description: "On selected plans, the AI Sales Rep emails your leads, reads their replies and tells you when someone is interested. AI phone calls, WhatsApp and SMS are coming soon.",
        points: ["Approve the first email or use autopilot", "Answers from the business details you enter", "Take over any lead at any time"],
      },
      {
        title: "Know the person before you reply",
        description: "Link contacts and organizations to their leads, deals and documents. Read the timeline to see what has already happened.",
        points: ["Contacts and organizations", "Notes and activity timeline", "Linked deals and documents"],
      },
    ],
    screens: [
      { file: "leads-teal", widths: [1600, 800], width: 1600, height: 1000, alt: "Leads screen with a list of leads, their status, temperature and value, and quick filters" },
    ],
    screenCaption: "The leads screen in teal, with sample data. You can change the colour in Settings.",
    outcomes: ["See which leads are new and who is looking after them", "Check where a lead came from", "Read the history before you call or write", "Step in when a lead tells the AI Sales Rep they are interested"],
  },
  {
    slug: "proposals",
    metaTitle: "Proposals and Contracts with Online Signing | ZODO",
    metaDescription: "Send proposals and contracts by link or email and let customers sign online. See when each one is viewed, accepted or declined, and keep a PDF copy.",
    title: "Proposals and Contracts",
    shortTitle: "Proposals",
    eyebrow: "Proposals and contracts",
    description: "Create a proposal or contract, send it by link or email, and let your customer sign it online.",
    heroSummary: "See when a document is viewed, accepted or declined, and keep it linked to the deal.",
    icon: FileCheck2,
    color: "orange",
    bestFor: "Teams that send quotes and contracts and want to know what happened after they pressed send.",
    primaryCta: "Start free trial",
    secondaryCta: "See it in a demo",
    featureBullets: ["Send by link or email", "Online viewing and signing", "Viewed, accepted and declined status", "PDF copy"],
    sections: [
      {
        title: "Create it from the deal",
        description: "Link each proposal or contract to the right deal and customer, so your team can find it later.",
        points: ["Proposals and contracts", "Linked deal and customer", "Send by link or email"],
      },
      {
        title: "Know when it is time to follow up",
        description: "See when your customer has viewed, accepted or declined the document. Use reminders for the ones still waiting.",
        points: ["Viewed status", "Accepted or declined status", "Reminders"],
      },
      {
        title: "Sign online and keep a copy",
        description: "Your customer opens the link, reads the document and signs online. You can keep a PDF copy with your records.",
        points: ["Online signing", "PDF copy", "File manager"],
      },
    ],
    screens: [
      { file: "proposals-orange", widths: [1600, 800], width: 1600, height: 1000, alt: "Proposals screen with draft, sent, viewed and accepted proposals and their amounts" },
    ],
    screenCaption: "The proposals screen in orange, with sample data. You can change the colour in Settings.",
    outcomes: ["Send a proposal without printing anything", "See which proposals are waiting for an answer", "Follow up after a customer has viewed the document", "Find the signed contract from the deal"],
  },
  {
    slug: "invoicing",
    metaTitle: "Invoices, Reminders and Payment Records | ZODO",
    metaDescription: "Create one-time and recurring invoices, send due and overdue reminders, and record full or partial payments. Keep them linked to your bookkeeping.",
    title: "Invoices and Payments",
    shortTitle: "Invoices",
    eyebrow: "Invoices and bookkeeping",
    description: "Send invoices, remind customers when payment is due and record what you have been paid.",
    heroSummary: "See what is paid, what is due and what is late, next to the customer and the deal.",
    icon: ReceiptText,
    color: "green",
    bestFor: "Owners who want invoices, recorded payments and basic books in the same place as their sales.",
    primaryCta: "Start free trial",
    secondaryCta: "Talk to us about invoicing",
    featureBullets: ["One-time and recurring invoices", "Due and overdue reminders", "Partial payments and refunds", "Bookkeeping and expenses"],
    sections: [
      {
        title: "Send the invoice",
        description: "Create an invoice for your customer and keep a PDF copy. Set up a recurring invoice for work you bill regularly.",
        points: ["One-time invoices", "Recurring invoices", "Invoice PDFs"],
      },
      {
        title: "Remind and record",
        description: "ZODO can send reminders before and after the due date. When you get paid, record the payment. ZODO does not charge cards.",
        points: ["Due and overdue reminders", "Partial payments", "Refunds"],
      },
      {
        title: "Keep your books up to date",
        description: "Recorded payments flow into bookkeeping. Add your expenses and import bank transactions from a CSV file.",
        points: ["Accounts, income and expenses", "Bank CSV import", "Recorded payments included"],
      },
    ],
    screens: [
      { file: "invoices-green", widths: [1600, 800], width: 1600, height: 1000, alt: "Invoices screen with draft, sent, partly paid, paid and overdue invoices" },
    ],
    screenCaption: "The invoices screen in green, with sample data. You can change the colour in Settings.",
    outcomes: ["See which invoices are unpaid or overdue", "Record a deposit and see the balance left", "Bill regular work with a recurring invoice", "Look at income and expenses together"],
  },
  {
    slug: "mobile-app",
    metaTitle: "Sales CRM in Your Phone Browser | ZODO Sales",
    metaDescription: "Use ZODO Sales CRM in the browser on your phone, tablet or computer. Check leads, update deals and finish tasks with no app store download needed.",
    title: "ZODO on Your Phone",
    shortTitle: "Mobile",
    eyebrow: "Phone, tablet and computer",
    description: "Open ZODO in the browser on your phone or tablet and work with the same records you use at your desk. There is no app store download.",
    heroSummary: "Sign in from your browser to check a lead, update a deal or finish a task.",
    icon: Smartphone,
    color: "cyan",
    bestFor: "People who meet customers in person or work away from a desk for part of the day.",
    primaryCta: "Start free trial",
    secondaryCta: "Book a demo",
    featureBullets: ["Runs in your phone browser", "No app store download", "Same records on every device", "Leads, deals, tasks and invoices"],
    sections: [
      {
        title: "Check before you walk in",
        description: "Open the contact or deal on your phone and read the latest notes before the meeting.",
        points: ["Contacts and organizations", "Deal details", "Notes and activity"],
      },
      {
        title: "Update it while you remember",
        description: "Add a note, log a call or complete a task right after the conversation. You need an internet connection.",
        points: ["Notes", "Call log", "Tasks"],
      },
      {
        title: "Stay in touch with the team",
        description: "Your updates go into the same workspace your team uses. Read notifications and team chat from the browser.",
        points: ["Shared workspace", "Notifications", "Team chat"],
      },
    ],
    screens: [
      { file: "phone-deals-grape", widths: [600], width: 600, height: 1298, alt: "Deals screen on a phone" },
      { file: "phone-leads-grape", widths: [600], width: 600, height: 1298, alt: "Leads screen on a phone" },
      { file: "phone-tasks-grape", widths: [600], width: 600, height: 1298, alt: "Tasks screen on a phone" },
    ],
    screenCaption: "Deals, leads and tasks in a phone browser, with sample data. You can change the colour in Settings.",
    outcomes: ["Look up a customer before a meeting", "Add notes without waiting to get back to your desk", "Check today's tasks from your phone", "Start on a computer and continue on a tablet"],
  },
];

export const salesProductFeatureMap = Object.fromEntries(
  salesProductFeaturePages.map((page) => [page.slug, page]),
) as Record<SalesProductFeatureSlug, SalesProductFeatureContent>;

export const salesProductFeatureNav = salesProductFeaturePages.map((page) => ({
  slug: page.slug,
  label: page.shortTitle,
  to: `/product/${page.slug}`,
}));
