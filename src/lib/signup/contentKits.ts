// What the "use your own AI" prompt asks for, per kind of business. The pages and sections come from
// the chosen design (getPageJobs); this adds the words and the trade questions. Pure.

export type ContentKit = {
  /** What goes under "services", in the owner's words. */
  offer: string;
  /** Item keys besides name and description. */
  offerFields: string[];
  offerCount: string;
  /** Only for trades that show separate listings or past work (goes under "projects"). */
  listings?: { label: string; fields: string[] };
  /** Who goes under "team", when a page shows people. */
  team?: string;
  /** Facts only the owner knows. The writer is not allowed to assume any of them. */
  ask: string[];
};

const KITS: Record<string, ContentKit> = {
  t1: { offer: "services you sell", offerFields: ["price"], offerCount: "3-8 services", listings: { label: "client case studies (problem, what you did, result)", fields: [] }, team: "key people", ask: ["How does a new client start?", "How do you charge (quote, retainer, fixed fee)?", "Which areas or industries do you serve?"] },
  t2: { offer: "services you sell", offerFields: ["price"], offerCount: "3-6 services", listings: { label: "stories, shoots or published work", fields: ["client"] }, ask: ["How do people commission you?", "How long does a typical job take?", "Who owns the final work?"] },
  t3: { offer: "ways people can work with you", offerFields: ["price"], offerCount: "3-6 offers", listings: { label: "selected work", fields: ["client"] }, ask: ["How does a project start?", "When are you available?", "How do you charge?"] },
  t4: { offer: "features of your product", offerFields: ["price"], offerCount: "4-8 features", ask: ["Who is it for and what problem does it solve?", "How does someone get started?", "What are the plans and prices?", "How do users get support?"] },
  t5: { offer: "treatments or styles", offerFields: ["price", "duration"], offerCount: "4-15 treatments", ask: ["Do you do home service? Where, and what does transport cost?", "Do you take a deposit? What if someone cancels?", "What hygiene steps do you actually follow?", "What should a client do or bring before the visit?"] },
  t6: { offer: "services (sales, rentals, management)", offerFields: ["price"], offerCount: "3-5 services", listings: { label: "properties available", fields: ["location", "size", "price"] }, ask: ["Which areas do you cover?", "How is a viewing booked, and is there a fee?", "What fees or commission apply?", "What documents does a buyer or tenant need?"] },
  t7: { offer: "dishes and drinks on your menu", offerFields: ["category", "price"], offerCount: "every dish you want listed", ask: ["Do you deliver? Where, how long, and what is the fee?", "How should people order, and how early for big orders?", "How can customers pay?", "Do you take table reservations or host private events?", "Any dietary options (vegetarian, halal and so on)?"] },
  t8: { offer: "treatments and services", offerFields: ["price"], offerCount: "4-12 services", team: "doctors and clinical staff", ask: ["How are visits booked? Do you take walk-ins?", "Which insurance or HMOs do you accept?", "What happens in an emergency?", "What should a first-time patient bring?"] },
  t9: { offer: "classes and membership plans", offerFields: ["days", "time", "price"], offerCount: "every class and plan", team: "coaches", ask: ["Can a beginner join? Is there a trial session?", "What should members bring?", "How do people pay for membership?"] },
  t10: { offer: "programmes and courses", offerFields: ["level", "duration", "fees"], offerCount: "every programme", ask: ["How does someone apply, and when?", "What are the entry requirements?", "How are fees paid?", "What does a normal week look like for students?"] },
  t11: { offer: "event packages", offerFields: ["price", "includes"], offerCount: "2-6 packages", listings: { label: "venues you use or own", fields: ["location", "capacity"] }, ask: ["How far ahead should people book?", "What deposit do you take, and what if an event is cancelled?", "Which cities do you cover?"] },
  t12: { offer: "jobs you do", offerFields: ["price"], offerCount: "4-10 services", listings: { label: "finished projects", fields: ["location"] }, ask: ["Is there a site visit or quote fee?", "Which areas do you work in?", "Do you give a warranty on your work?", "How do clients pay (deposit, stages)?"] },
  t13: { offer: "clothing and collections you sell", offerFields: ["sizes", "price"], offerCount: "3-10 lines", ask: ["Where do you deliver, how long does it take, and what does it cost?", "Do you accept returns or exchanges? On what terms?", "Which sizes do you carry, and can you make to measure?", "How can customers pay?"] },
  t14: { offer: "product types you sell", offerFields: ["price"], offerCount: "3-10 types", ask: ["Where do you deliver, how long does it take, and what does it cost?", "What is your returns or warranty policy?", "Are your goods original? Say so only if you can prove it.", "How can customers pay?", "Can people pick up, and where?"] },
  t15: { offer: "services (sales, servicing, detailing)", offerFields: ["price"], offerCount: "3-6 services", listings: { label: "cars for sale", fields: ["year", "mileage", "condition", "price"] }, ask: ["Can buyers inspect or test drive? How is it booked?", "What papers come with a car?", "Do you take swaps, or offer payment plans?", "Do you deliver outside your city?"] },
  t16: { offer: "ways to take part (departments, programmes)", offerFields: ["days", "time", "fees"], offerCount: "3-10 items", listings: { label: "groups or communities", fields: ["days", "location"] }, team: "leaders", ask: ["Who can join, and how?", "When and where do you meet?", "Is there a membership fee or a way to give?"] },
  t17: { offer: "things people can hire you for", offerFields: ["price"], offerCount: "2-5 offers", listings: { label: "pieces a new reader should start with", fields: [] }, ask: ["What do you write about, and for whom?", "How often do you publish?", "How do people reach you for collaborations?"] },
  t18: { offer: "room types", offerFields: ["price", "guests"], offerCount: "every room type", ask: ["What time is check-in and check-out?", "What comes with a room (power, water, Wi-Fi, breakfast, parking)?", "Do you take a deposit? What if a guest cancels?", "What are the house rules?", "How do guests find you?"] },
  t19: { offer: "perfume, skincare and make-up you sell", offerFields: ["sizes", "price"], offerCount: "3-10 lines", ask: ["How do customers choose a scent or product with you?", "Where do you deliver, how long does it take, and what does it cost?", "Are your products original? Say so only if you can prove it.", "Do you sell testers, gift sets or wrapping?", "How can customers pay?"] },
  t20: { offer: "phones, laptops and gadgets you sell", offerFields: ["condition", "price"], offerCount: "3-10 types", ask: ["Do you sell new, UK used, or both? How do you test used devices?", "What warranty do you give, if any?", "Do you take swaps or trade-ins?", "Where do you deliver, how long does it take, and what does it cost?", "How can customers pay?"] },
  t21: { offer: "foodstuff and groceries you sell", offerFields: ["measure (bag, bucket, piece)", "price"], offerCount: "5-12 lines", ask: ["Which areas do you deliver to, on which days, and at what cost?", "Is there a minimum order?", "What happens if something is out of stock?", "Do you take bulk orders?", "How can customers pay?"] },
  t22: { offer: "furniture and home pieces you sell", offerFields: ["size", "material", "price"], offerCount: "3-10 lines", ask: ["Do you make to order? How long does it take?", "How do delivery and assembly work, and what do they cost?", "Can customers choose colours, fabric or sizes?", "Do you give a warranty?", "How do customers pay (deposit, stages)?"] },
  t23: { offer: "jewellery, watches and bags you sell", offerFields: ["metal or material", "price"], offerCount: "3-10 lines", ask: ["What metals and stones do you use? Say only what you can prove.", "Do you engrave or make custom pieces?", "How do customers find their ring size?", "Where do you deliver, how long does it take, and what does it cost?", "How can customers pay?"] },
  t24: { offer: "gifts and toys you sell", offerFields: ["age range", "price"], offerCount: "3-10 lines", ask: ["Do you wrap gifts and write cards? What does it cost?", "Can you deliver to the person receiving the gift, on a set date?", "Where do you deliver, how long does it take, and what does it cost?", "Do you make custom gift boxes?", "How can customers pay?"] },
  generic: { offer: "services or products you sell", offerFields: ["price"], offerCount: "3-8 items", ask: ["How does a customer order or book?", "Which areas do you serve?", "How can customers pay?"] },
};

export function contentKit(industryKey: string): ContentKit {
  return KITS[industryKey] ?? KITS.generic!;
}
