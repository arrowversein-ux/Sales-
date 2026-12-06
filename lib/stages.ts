import type { Stage } from "@prisma/client";

export const STAGES: { id: Stage; label: string }[] = [
  { id: "NEW", label: "New Lead" },
  { id: "RESEARCHING", label: "Researching" },
  { id: "QUALIFIED", label: "Qualified" },
  { id: "CONTACTED", label: "Contacted" },
  { id: "REPLIED", label: "Email Replied" },
  { id: "INTERESTED", label: "Interested" },
  { id: "MEETING_SCHEDULED", label: "Meeting Scheduled" },
  { id: "PROPOSAL_SENT", label: "Proposal Sent" },
  { id: "NEGOTIATION", label: "Negotiation" },
  { id: "WON", label: "Won" },
  { id: "LOST", label: "Lost" },
];
export const stageLabel = (s: Stage) => STAGES.find((x) => x.id === s)?.label ?? s;
export const stageIndex = (s: Stage) => STAGES.findIndex((x) => x.id === s);

export const SERVICES = [
  "Meta Ads Management",
  "Google Ads Management",
  "Social Media Management",
  "Branding & Brand Strategy",
  "Content Creation",
  "Product Photography",
  "Video & Content Shoots",
  "Influencer Marketing",
  "Creative Designing",
  "Complete Digital Marketing",
] as const;

export const INBOUND_CATEGORIES = [
  "new_inquiry",
  "interested",
  "pricing_question",
  "service_question",
  "meeting_request",
  "negotiation",
  "not_interested",
  "unsubscribe",
  "out_of_office",
  "bounce",
  "spam_or_irrelevant",
  "other",
] as const;
export type InboundCategory = (typeof INBOUND_CATEGORIES)[number];
