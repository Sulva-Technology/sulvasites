// Five made-up businesses for measuring the signup build, typed the way real owners type:
// short, lower-case, missing punctuation. `answers` is the signup form, `paste` is what a
// ChatGPT/Gemini answer to the copy-paste prompt typically looks like (partial, with chatter
// around the JSON), and `ownerWords` is the free-text an owner would give an in-app interview.
// Phone numbers are placeholders, not real lines.

export const SIGNUP_BUSINESSES = [
  {
    id: "ankara-boutique",
    templateKey: "t13",
    answers: { businessName: "Adunni Prints", whatTheyDo: "ankara dresses and tops, ready to wear and custom sewing", city: "Lagos", whatsapp: "08030000001", sellOnline: true },
    ownerWords:
      "we sell ankara gowns, two piece sets, bubu and kids ankara. gowns from 18k, 2 piece 25k, bubu 15k, kids from 8k. custom sewing takes 1 week. " +
      "we are in yaba but we deliver all over lagos 2-3 days, outside lagos by gig. order on whatsapp 08030000001 or dm on ig @adunniprints. " +
      "open mon-sat 9am-7pm. our fabrics are 100% cotton and we do plus size. one customer said 'the fit was perfect, i got so many compliments' - tolu",
    paste: `Here is your business information in JSON format:
\`\`\`json
{
  "businessName": "Adunni Prints",
  "whatWeDo": "Ready-to-wear and custom ankara dresses, two-piece sets and bubus in Lagos.",
  "city": "Lagos",
  "areasServed": "All of Lagos (2-3 days); outside Lagos by GIG",
  "openingHours": "Mon-Sat 9am-7pm",
  "contact": { "whatsapp": "08030000001", "instagram": "@adunniprints" },
  "services": [
    { "name": "Ankara gowns", "description": "Ready to wear, sizes 8 to 22", "price": "from ₦18,000" },
    { "name": "Two-piece sets", "description": "Top and skirt or trousers", "price": "₦25,000" },
    { "name": "Bubu", "description": "Free size, breathable cotton", "price": "₦15,000" },
    { "name": "Kids ankara", "description": "", "price": "from ₦8,000" }
  ],
  "testimonials": [{ "name": "Tolu", "quote": "The fit was perfect, I got so many compliments." }],
  "sellOnline": true
}
\`\`\`
Let me know if you want me to add anything else!`,
  },
  {
    id: "small-chops-ibadan",
    templateKey: "t7",
    answers: { businessName: "Mama Ronke Small Chops", whatTheyDo: "small chops, puff puff, samosa, spring rolls and party catering", city: "Ibadan", whatsapp: "08030000002", sellOnline: false },
    ownerWords:
      "small chops and catering for parties, birthdays, office events in ibadan. packs: 50 pcs 10k, 100 pcs 18k. jollof and fried rice per cooler from 45k. " +
      "we need 3 days notice for big orders. bodija. delivery in ibadan. call or whatsapp 08030000002",
    paste: `{
  "businessName": "Mama Ronke Small Chops",
  "whatWeDo": "Small chops and party catering in Ibadan",
  "address": "Bodija, Ibadan",
  "services": [
    { "name": "Small chops pack (50 pieces)", "price": "₦10,000" },
    { "name": "Small chops pack (100 pieces)", "price": "₦18,000" },
    { "name": "Party jollof or fried rice (per cooler)", "price": "from ₦45,000" }
  ],
  "faqs": [{ "question": "How early should I order?", "answer": "Three days before your event for big orders." }]
}`,
  },
  {
    id: "phone-accessories-cv",
    templateKey: "t14",
    answers: { businessName: "Gadget Plug CV", whatTheyDo: "phone accessories, chargers, power banks, airpods, cases", city: "Ikeja, Lagos", whatsapp: "08030000003", sellOnline: true },
    ownerWords:
      "computer village ikeja shop. iphone and samsung chargers, original 20w charger 12k, oraimo power bank 20000mah 22k, cases from 3k, screen guard 2k, airpods pro copy 15k. " +
      "nationwide delivery. we test everything before you pay. open mon-sat 8-6",
    paste: `Sure! {"businessName":"Gadget Plug CV","whatWeDo":"Phone accessories in Computer Village","services":[{"name":"20W charger","price":"12000"},{"name":"Oraimo 20000mAh power bank","price":"22000"},{"name":"Phone cases","price":"from 3000"}],"openingHours":"Mon-Sat 8am-6pm","contact":{"whatsapp":"08030000003"}`,
  },
  {
    id: "salon-abuja",
    templateKey: "t5",
    answers: { businessName: "Glow by Zainab", whatTheyDo: "hair salon braids wigs and home service", city: "Abuja", whatsapp: "08030000004", sellOnline: false },
    ownerWords:
      "knotless braids from 25k, cornrows 8k, wig install 15k, wig revamp 10k. home service in wuse, maitama, garki, gwarinpa (transport extra). salon in wuse 2. " +
      "book on whatsapp 08030000004 or ig @glowbyzainab. tue-sun 9-8. reviews: 'zainab is so gentle with my edges' - amaka",
    paste: "",
  },
  {
    id: "campus-food",
    templateKey: "t7",
    answers: { businessName: "Chop Express UNN", whatTheyDo: "rice beans spag and swallow for students", city: "Nsukka", whatsapp: "08030000005", sellOnline: false },
    ownerWords:
      "food near unn main gate. jollof rice + chicken 2,500, rice and beans 1,200, spag 1,500, eba and egusi 1,800. delivery to hostels 300. " +
      "open 7am to 9pm everyday. order on whatsapp 08030000005",
    paste: "food near unn gate, rice and beans, spag, swallow. delivery to hostels. whatsapp 08030000005",
  },
];
