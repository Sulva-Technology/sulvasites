// Sample shops for the six glass designs (t19 to t24): one believable Nigerian store each.
import type { PageData, Section } from "@/lib/pageSchema";
import type { ShopData, ShopProduct } from "@/lib/shop/types";
import { withFocus } from "@/lib/photoFocus";
import { photoUrl } from "@/lib/stockPhotos";
import type { TemplateProps } from "@/templates/registry";

type Opts = Record<string, string>;
type Extra = { compare?: number; featured?: boolean; options?: Array<[Opts, number | null, (number | null)?]> };

/** Pictures whose subject stands away from the middle. */
const OFF_CENTRE: Record<string, number> = { "photo-1530325553241-4f6e7690cf36": 90, "photo-1505740420928-5e560c06d30e": 80, "photo-1513506003901-1e6a229e2d15": 25 };

const img = (id: string, alt = "") => ({ url: OFF_CENTRE[id] ? withFocus(photoUrl(id), { x: OFF_CENTRE[id], y: 50 }) : photoUrl(id), alt });

/** Prices are in naira. `options` rows are [choices, stock, price when it differs]. */
function product(slug: string, name: string, categoryId: string, price: number, lines: string[], photos: string[], extra: Extra = {}): ShopProduct {
  return {
    id: `p-${slug}`,
    slug,
    name,
    description: lines.join("\n"),
    images: photos.map((id) => img(id, name)),
    priceKobo: price * 100,
    compareAtKobo: extra.compare ? extra.compare * 100 : null,
    categoryId,
    featured: !!extra.featured,
    position: 0,
    variants: (extra.options ?? []).map(([options, stock, own], n) => ({ id: `p-${slug}-v${n + 1}`, options, priceKobo: own ? own * 100 : null, stock, sku: null, position: n })),
  };
}

function shop(categories: Array<[slug: string, name: string]>, products: ShopProduct[], settings: Partial<ShopData["settings"]>): ShopData {
  return {
    siteId: "sample",
    currency: "NGN",
    settings: { deliveryFeeKobo: 250000, pickupEnabled: true, pickupNote: null, checkoutMode: "card_and_whatsapp", whatsappNumber: null, ...settings },
    categories: categories.map(([slug, name], position) => ({ id: slug, slug, name, position })),
    products: products.map((p, position) => ({ ...p, position })),
  };
}

type Sample = { profile: Partial<TemplateProps["profile"]> & { business_name: string }; home: Section[]; about: Section[]; contact: Section[]; shop: () => ShopData };

const hero = (headline: string, subtext: string, ctaText: string, photo: string, ctaHref = ""): Section => ({ type: "hero", headline, subtext, ctaText, ctaHref, image: img(photo) });
const contact = (showForm = false): Section => ({ type: "contact_card", showForm, mapLink: "" });
const values = (photo: string, ...items: Array<[string, string]>): Section => ({ type: "values", items: items.map(([title, desc]) => ({ title, desc })), image: img(photo) });
const services = (...items: Array<[string, string, string]>): Section => ({ type: "services", items: items.map(([title, desc, photo]) => ({ title, desc, photoUrl: photoUrl(photo, 900) })) });
const ways = (title: string, description: string, ...items: Array<[string, string, string, string]>): Section => ({
  type: "use_cases", title, description, items: items.map(([t, d, linkText, photo]) => ({ title: t, description: d, linkText, linkHref: "", photoUrl: photoUrl(photo, 900) })),
});
const faq = (title: string, ...items: Array<[string, string]>): Section => ({ type: "faq", title, items: items.map(([question, answer]) => ({ question, answer })) });
const story = (title: string, body: string): Section => ({ type: "richtext", title, body });
const said = (photo: string, ...items: Array<[string, string, string]>): Section => ({ type: "testimonials", title: "What customers say", items: items.map(([name, role, quote]) => ({ name, role, company: "", quote })), image: img(photo) });
const gallery = (title: string, ...photos: Array<[string, string]>): Section => ({ type: "gallery", title, images: photos.map(([id, alt]) => img(id, alt)) });

const SAMPLES: Record<string, Sample> = {
  t19: {
    profile: {
      business_name: "Adùn Parfums",
      tagline: "Perfume, skincare and make-up in Surulere.",
      description: "Perfume and beauty shop.",
      address: "18 Adeniran Ogunsanya Street, Surulere, Lagos",
      phone: "+234 803 555 0119",
      email: "hello@adunparfums.example",
      whatsapp: "+2348035550119",
      socials: { instagram: "https://instagram.com", tiktok: "https://tiktok.com", hours: "Mon to Sat · 10:00 to 19:00\nSunday · Closed" },
    },
    home: [
      hero("The trail you leave behind", "Perfume, skincare and make-up chosen for our heat, our skin and our occasions.", "Find your scent", "photo-1608528577891-eb055944f2e7"),
      values("photo-1589156280159-27698a70f29e", ["Smell it first", "Every perfume has a tester on the counter in Surulere."], ["Chosen for heat", "We wear each one through a Lagos afternoon before we stock it."], ["Wrapped if you ask", "Tell us at checkout and it leaves here ready to give."]),
      said("photo-1516975080664-ed2fc6a32937", ["Bisi A.", "Surulere", "I asked for something that would last a wedding. It was still there at the after-party."], ["Kunle O.", "Yaba", "They sent three samples with my order so I could choose the next one."]),
      faq("Before you order", ["How do I choose without smelling it?", "Start with a mood you already like, then read the notes from First to Stays. Message us two perfumes you own and we will suggest a third."], ["Where do you deliver?", "Across Lagos and to other states by courier. The fee shows at checkout."], ["Can I return a perfume?", "Yes, within 7 days, if the seal is unbroken."]),
      contact(),
    ],
    about: [
      hero("We started with one bottle", "A counter in Surulere, a shelf of testers and a habit of asking where you are going tonight.", "Visit the counter", "photo-1617897903246-719242758050", "/contact"),
      story("How we choose", "<p>Heat changes perfume. So we wear every scent outdoors for a full day before it earns a place on the shelf, and we write down what we smell at noon, at four and at night.</p><p>That is what you read on each product: what comes <strong>first</strong>, what comes <strong>then</strong>, and what <strong>stays</strong>.</p>"),
      ways("Ways to choose", "Three places to begin if you do not know the name yet.", ["For the office", "Clean and close to the skin, so the meeting is about you.", "Shop fresh scents", "photo-1608571423902-eed4a5ad8108"], ["For the owambe", "Rose, oud and saffron. Made to be noticed across a hall.", "Shop evening scents", "photo-1608528577891-eb055944f2e7"], ["For your face", "Creams and oils that sit well under powder.", "Shop skincare", "photo-1619451334792-150fd785ee74"]),
      gallery("Around the counter", ["photo-1608528577891-eb055944f2e7", "Red Diamond on the stone counter"], ["photo-1596462502278-27bfdc403348", "New make-up arrivals"], ["photo-1617897903246-719242758050", "Night oil on oak"], ["photo-1571875257727-256c39da42af", "Lip colours for the season"], ["photo-1516975080664-ed2fc6a32937", "Brushes, cleaned and ready"], ["photo-1608571423902-eed4a5ad8108", "Rose body oil in the afternoon light"]),
    ],
    contact: [hero("Come and smell something", "The testers are out from 10 in the morning. Or message us and we will talk you through it.", "Send a message", "photo-1571875257727-256c39da42af", "#contact"), contact(true)],
    shop: () =>
      shop(
        [["perfume", "Perfume"], ["skincare", "Skincare"], ["make-up", "Make-up"], ["gift-sets", "Gift sets"]],
        [
          product("red-diamond", "Red Diamond", "perfume", 38000, ["A red that walks in before you do. Rose and saffron over warm oud, made for evenings.", "", "Type: Eau de parfum", "Mood: Floral, Oud", "First: Bergamot, pink pepper", "Then: Rose, saffron, plum", "Stays: Amber, oud, vanilla", "Lasts: About 8 hours on skin"], ["photo-1608528577891-eb055944f2e7", "photo-1531123897727-8f129e1688ce"], { featured: true, options: [[{ Size: "30ml" }, 9], [{ Size: "50ml" }, 6, 54000], [{ Size: "100ml" }, 2, 82000]] }),
          product("noon-oil", "Noon Body Oil", "perfume", 24500, ["Neroli and orange peel in a light oil that cools as it dries.", "", "Type: Perfumed body oil", "Mood: Fresh", "First: Orange peel, mint", "Then: Neroli, green tea", "Stays: White musk", "Size: 100ml"], ["photo-1608571423902-eed4a5ad8108"], { featured: true }),
          product("night-repair", "Night Repair", "skincare", 18500, ["A rich cream for skin that has been in air conditioning all day.", "", "Type: Face cream", "For: Dry and normal skin", "Use: At night, on clean skin", "Size: 50ml"], ["photo-1619451334792-150fd785ee74"], { featured: true }),
          product("cedar-hour", "Cedar Hour", "perfume", 31000, ["Dry wood and warm resin with a little smoke at the edge.", "", "Type: Perfume oil", "Mood: Woody", "First: Cardamom, black pepper", "Then: Cedar, vetiver", "Stays: Amber, dry woods", "Size: 30ml"], ["photo-1617897903246-719242758050"], { compare: 36000, featured: true }),
          product("everyday-face", "The Everyday Face", "make-up", 27500, ["Six pieces that do a full face in ten minutes.", "", "Type: Make-up set", "Inside: Two brushes, mascara, lipstick, blusher and powder"], ["photo-1596462502278-27bfdc403348"], { featured: true, options: [[{ Tone: "Warm" }, 7], [{ Tone: "Deep" }, 4], [{ Tone: "Rich" }, 0]] }),
          product("lip-colours", "Lip Colours", "make-up", 7500, ["Soft matte colour that does not crack by lunchtime.", "", "Type: Liquid lipstick", "Finish: Matte"], ["photo-1571875257727-256c39da42af"], { options: [[{ Colour: "Wine" }, 12], [{ Colour: "Brown" }, 9], [{ Colour: "Red" }, 3]] }),
          product("brush-pot", "The Brush Pot", "make-up", 16000, ["Twelve soft brushes in a black pot that keeps its lid on in a bag.", "", "Type: Brush set", "Pieces: 12"], ["photo-1516975080664-ed2fc6a32937"]),
          product("gift-pair", "Rose and Resin Pair", "gift-sets", 58000, ["Red Diamond 30ml and Cedar Hour together, boxed with a ribbon.", "", "Type: Gift set", "Mood: Floral, Woody", "Inside: Two 30ml bottles"], ["photo-1608528577891-eb055944f2e7", "photo-1617897903246-719242758050"], { compare: 69000, options: [[{}, 5]] }),
        ],
        { pickupNote: "Collect from the counter in Surulere, Mon to Sat, 10:00 to 19:00." },
      ),
  },
  t20: {
    profile: {
      business_name: "Kàdà",
      tagline: "Phones, laptops and audio in Computer Village.",
      description: "Phones and gadgets shop.",
      address: "Shop 14, Computer Village, Ikeja, Lagos",
      phone: "+234 803 555 0120",
      email: "hello@kada.example",
      whatsapp: "+2348035550120",
      socials: { instagram: "https://instagram.com", twitter: "https://x.com", hours: "Mon to Sat · 09:00 to 18:30\nSunday · Closed" },
    },
    home: [
      hero("Turn it up. Pay less.", "Phones, laptops and audio, tested on our bench in Ikeja before they reach you.", "Shop everything", "photo-1505740420928-5e560c06d30e"),
      values("photo-1496181133206-80ce9b88a853", ["Tested before it leaves", "We charge it, call on it and check every port on the bench."], ["The condition is on the card", "New or UK used. You see which before you tap."], ["Bring it back", "Seven days to return it if it is not what we described."]),
      faq("Straight answers", ["What does UK used mean?", "Used abroad, brought in, then opened and tested here. Any mark on the body is shown in the photos."], ["Is there a warranty?", "New items carry the maker's warranty. UK used items carry ours for 30 days."], ["Do you take my old phone?", "Yes. Bring it to Shop 14 and we will take its value off the new one."], ["How fast is delivery?", "Orders paid before noon leave the shop the same day within Lagos."]),
      contact(),
    ],
    about: [
      hero("One bench, no stories", "We opened Kàdà because buying a used laptop should not feel like a gamble.", "See what is in stock", "photo-1587829741301-dc798b83add3"),
      story("What happens on the bench", "<p>Every device goes through the same list before it gets a price.</p><ul><li>Battery health read and written down</li><li>Screen, speakers, cameras and ports tried one by one</li><li>Locked or reported devices sent back</li></ul>"),
      services(["Trade in your phone", "Bring the old one, leave with the new one and pay the difference.", "photo-1511707171634-5f897ff02aa9"], ["Set up and transfer", "We move your photos, chats and contacts while you wait.", "photo-1496181133206-80ce9b88a853"], ["Repairs", "Screens, batteries and charging ports, done in the shop.", "photo-1527864550417-7fd91fc51a46"]),
      gallery("On the shelf this week", ["photo-1505740420928-5e560c06d30e", "Studio headphones in black"], ["photo-1523275335684-37898b6baf30", "Watches, both straps"], ["photo-1546435770-a3e426bf472b", "Over-ear Pro"], ["photo-1606220588913-b3aacb4d2f46", "Pocket Buds"], ["photo-1587829741301-dc798b83add3", "Slim keyboard"], ["photo-1583394838336-acd977736f90", "On-ear Wired"]),
    ],
    contact: [hero("Ask before you pay", "Send us the name of a device and we will tell you the price and the condition.", "Send a message", "photo-1546435770-a3e426bf472b", "#contact"), contact(true)],
    shop: () =>
      shop(
        [["phones", "Phones"], ["laptops", "Laptops"], ["audio", "Audio"], ["watches", "Watches"], ["accessories", "Accessories"]],
        [
          product("studio-headphones", "Studio Headphones", "audio", 84000, ["Closed-back sound that keeps the generator outside.", "", "Condition: New", "Battery: 30 hours", "Charge: USB-C", "Weight: 250g"], ["photo-1505740420928-5e560c06d30e", "photo-1546435770-a3e426bf472b"], { featured: true, compare: 96000, options: [[{ Colour: "Black" }, 6], [{ Colour: "Silver" }, 3], [{ Colour: "Blue" }, 0]] }),
          product("phone-x-256", "Phone X 256GB", "phones", 265000, ["Clean body, new screen guard, every camera tested.", "", "Condition: UK used", "Battery: 89% health", "Charge: Cable and wireless", "Screen: 5.8 inches"], ["photo-1511707171634-5f897ff02aa9"], { featured: true, options: [[{ Storage: "64GB" }, 4, 210000], [{ Storage: "256GB" }, 2]] }),
          product("over-ear-pro", "Over-ear Pro", "audio", 148000, ["Noise cancelling that holds up on a danfo.", "", "Condition: New", "Battery: 38 hours", "Charge: USB-C", "Weight: 254g"], ["photo-1546435770-a3e426bf472b"], { featured: true }),
          product("air-laptop-13", "Air Laptop 13", "laptops", 420000, ["Light enough to forget it is in the bag.", "", "Condition: UK used", "Memory: 8GB", "Storage: 256GB", "Battery: About 9 hours", "Weight: 1.3kg"], ["photo-1496181133206-80ce9b88a853"], { featured: true }),
          product("pocket-buds", "Pocket Buds", "audio", 32000, ["Small case, strong bass, no wires to untangle.", "", "Condition: New", "Battery: 24 hours with the case", "Charge: USB-C", "Weight: 48g"], ["photo-1606220588913-b3aacb4d2f46"], { featured: true, options: [[{}, 11]] }),
          product("watch-slim", "Watch Slim", "watches", 58500, ["Steps, calls and a face you can read in the sun.", "", "Condition: New", "Battery: 7 days", "Strap: Silicone"], ["photo-1523275335684-37898b6baf30"], { featured: true, options: [[{ Colour: "White" }, 5], [{ Colour: "Grey" }, 5]] }),
          product("on-ear-wired", "On-ear Wired", "audio", 18500, ["Plug in and play. Nothing to charge.", "", "Condition: New", "Battery: None needed", "Plug: 3.5mm", "Weight: 160g"], ["photo-1583394838336-acd977736f90"]),
          product("quiet-mouse", "Quiet Mouse", "accessories", 9500, ["Soft clicks for late nights.", "", "Condition: New", "Battery: One AA", "Link: USB receiver"], ["photo-1527864550417-7fd91fc51a46"]),
          product("slim-keyboard", "Slim Keyboard", "accessories", 41000, ["Full number pad, low keys, made for long documents.", "", "Condition: UK used", "Battery: About a month", "Link: Bluetooth"], ["photo-1587829741301-dc798b83add3"], { compare: 48000 }),
        ],
        { pickupNote: "Collect from Shop 14, Computer Village, Mon to Sat, 09:00 to 18:30.", deliveryFeeKobo: 300000 },
      ),
  },
  t21: {
    profile: {
      business_name: "Ọjà Fresh",
      tagline: "The market, delivered to Yaba, Surulere, Ikeja and Lekki.",
      description: "Groceries and foodstuff.",
      address: "7 Montgomery Road, Yaba, Lagos",
      phone: "+234 803 555 0121",
      email: "orders@ojafresh.example",
      whatsapp: "+2348035550121",
      socials: { instagram: "https://instagram.com", facebook: "https://facebook.com", hours: "Mon to Sat · 07:00 to 18:00\nSunday · Closed" },
    },
    home: [
      hero("Market day, no traffic", "Buy by the paint bucket, the bag or the piece. We go at dawn and pick it the way you would.", "Start your basket", "photo-1542838132-92c53300491e"),
      values("photo-1582284540020-8acbe03f4924", ["Picked at dawn", "Our buyers are in Mile 12 before the sun is."], ["Sold the way you know", "Paint buckets, bags, baskets and pieces, with the weight beside them."], ["Swaps are your call", "If something is not good that morning we message you before we change it."]),
      faq("Before the first basket", ["Which areas do you deliver to?", "Yaba, Surulere, Ikeja and Lekki. The fee for your area shows at checkout."], ["When does my basket arrive?", "Order before 6 in the evening and it goes out the next morning."], ["Is there a smallest order?", "No. One pineapple is fine, though the delivery fee stays the same."], ["What if something is not fresh?", "Send a photo the same day and we take it off your next basket."]),
      contact(),
    ],
    about: [
      hero("Two sisters and a van", "Ọjà Fresh began as a Saturday run for our street. Now it is every morning except Sunday.", "Shop the market", "photo-1583258292688-d0213dc5a3a8"),
      story("How we buy", "<p>We buy from the same stalls each week, because the seller who knows you keeps the good ones back. Tomatoes are pressed, onions are weighed and rice is poured out and looked at before it is bagged again.</p>"),
      ways("Ways to shop", "Most baskets are one of these three.", ["The weekly restock", "Vegetables, fruit and the tins that ran out.", "Shop fruit and veg", "photo-1594282486552-05b4d80fbb9f"], ["Cooking for a crowd", "Bags and baskets for owambe, church and office lunch.", "Shop in bulk", "photo-1586201375761-83865001e31c"], ["Stew tonight", "Tomatoes, onions, pepper and oil, already measured.", "See the bundle", "photo-1582284540020-8acbe03f4924"]),
      gallery("This morning", ["photo-1582284540020-8acbe03f4924", "Tomatoes from the first stall"], ["photo-1508747703725-719777637510", "Red onions, dry and firm"], ["photo-1447175008436-054170c2e979", "Carrots with their tops on"], ["photo-1551754655-cd27e38d2076", "Corn, still in the husk"], ["photo-1603833665858-e61d17a86224", "Bananas at the right yellow"], ["photo-1604977042946-1eecc30f269e", "Cucumbers"]),
    ],
    contact: [hero("Talk to the buyers", "Need fifty tubers by Friday? Tell us today and we will price it.", "Send a message", "photo-1508747703725-719777637510", "#contact"), contact(true)],
    shop: () =>
      shop(
        [["fruit-and-veg", "Fruit and veg"], ["rice-beans-garri", "Rice, beans, garri"], ["pepper-and-spices", "Pepper and spices"], ["oil-and-provisions", "Oil and provisions"], ["bundles", "Bundles"]],
        [
          product("tomatoes", "Tomatoes", "fruit-and-veg", 9500, ["Firm and red, for stew or salad.", "", "Sold by: Paint bucket, about 4kg", "Keeps: 5 days, out of the fridge"], ["photo-1582284540020-8acbe03f4924"], { featured: true, options: [[{}, 24]] }),
          product("red-onions", "Red onions", "fruit-and-veg", 31000, ["Dry skins and no soft ones at the bottom.", "", "Sold by: Bag, about 25kg", "Keeps: 3 weeks, somewhere airy"], ["photo-1508747703725-719777637510"], { featured: true, options: [[{ Bag: "Half bag" }, 8, 16500], [{ Bag: "Full bag" }, 5]] }),
          product("long-grain-rice", "Long-grain rice", "rice-beans-garri", 82000, ["Clean, stone-free and separate when it cooks.", "", "Sold by: Bag, 10 to 50kg", "Keeps: 6 months, sealed"], ["photo-1586201375761-83865001e31c"], { featured: true, compare: 88000, options: [[{ Bag: "10kg" }, 14, 18500], [{ Bag: "25kg" }, 9, 43000], [{ Bag: "50kg" }, 6]] }),
          product("pineapple", "Pineapple", "fruit-and-veg", 2200, ["Heavy for its size, which means sweet.", "", "Sold by: Each"], ["photo-1550258987-190a2d41a8ba"], { featured: true }),
          product("carrots", "Carrots", "fruit-and-veg", 1800, ["Crisp, washed and bundled.", "", "Sold by: Bunch, about 1kg"], ["photo-1447175008436-054170c2e979"], { featured: true }),
          product("sweet-corn", "Fresh corn", "fruit-and-veg", 2500, ["Boil it, roast it, still in the husk.", "", "Sold by: 6 cobs"], ["photo-1551754655-cd27e38d2076"], { featured: true }),
          product("watermelon", "Watermelon", "fruit-and-veg", 3500, ["Knocked on, listened to, then bought.", "", "Sold by: Each, about 5kg"], ["photo-1587049352846-4a222e784d38"], { featured: true }),
          product("avocado", "Avocado", "fruit-and-veg", 2800, ["Two ready today, two for the weekend.", "", "Sold by: Pack of 4"], ["photo-1523049673857-eb18f1d7b578"], { featured: true }),
          product("cabbage", "Cabbage", "fruit-and-veg", 1500, ["Tight heads, trimmed.", "", "Sold by: Each"], ["photo-1594282486552-05b4d80fbb9f"]),
          product("sweet-peppers", "Sweet peppers", "pepper-and-spices", 3200, ["Red, yellow, orange and green.", "", "Sold by: Pack of 4"], ["photo-1563565375-f3fdfdbefa83"]),
          product("cooking-oil", "Cooking oil", "oil-and-provisions", 11800, ["Light oil for frying and dressing.", "", "Sold by: 3 litre bottle"], ["photo-1474979266404-7eaacbcd87c5"], { options: [[{}, 0]] }),
          product("bananas", "Bananas", "fruit-and-veg", 2000, ["Yellow with a little green left.", "", "Sold by: Bunch"], ["photo-1603833665858-e61d17a86224"]),
          product("mangoes", "Mangoes", "fruit-and-veg", 6000, ["Sweet, with almost no thread.", "", "Sold by: Basket of 12"], ["photo-1553279768-865429fa0078"]),
          product("stew-for-eight", "Stew for eight", "bundles", 22400, ["Everything for one big pot, measured and washed. You bring the meat.", "", "Sold by: Bundle", "Contains: Tomatoes, red onions, sweet peppers, cooking oil"], ["photo-1518843875459-f738682238a6", "photo-1582284540020-8acbe03f4924"], { featured: true }),
        ],
        { pickupNote: "Collect from Montgomery Road, Yaba, from 09:00.", deliveryFeeKobo: 150000, deliveryZones: [{ name: "Yaba", feeKobo: 150000 }, { name: "Surulere", feeKobo: 200000 }, { name: "Ikeja", feeKobo: 250000 }, { name: "Lekki", feeKobo: 350000 }] },
      ),
  },
  t22: {
    profile: {
      business_name: "Ilé Living",
      tagline: "Furniture and lighting made in Lagos.",
      description: "Furniture and home store.",
      address: "22 Admiralty Way, Lekki Phase 1, Lagos",
      phone: "+234 803 555 0122",
      email: "hello@ileliving.example",
      whatsapp: "+2348035550122",
      socials: { instagram: "https://instagram.com", hours: "Mon to Sat · 10:00 to 18:00\nSunday · 13:00 to 17:00" },
    },
    home: [
      hero("Come home to it", "Sofas, chairs and lighting made in Lagos. Tap a price in the room to see the piece.", "Shop this room", "photo-1586023492125-27b2c045efd7"),
      values("photo-1615066390971-03e4e1c36ddf", ["Built here", "Frames are cut and joined in our Ajah workshop."], ["Sized before you buy", "Width, depth and height on every piece, and a check for your wall."], ["Carried in", "We bring it up the stairs and take the wrapping away."]),
      faq("Good to know", ["How long does an order take?", "Pieces in the showroom go out within the week. Made to order takes about four weeks."], ["Can I choose the fabric?", "Yes. Pick from the list on the page or come and touch the swatches."], ["Do you deliver outside Lagos?", "Yes, by road. Message us the city for a price."], ["What if it does not fit through the door?", "Send us the door width first and we will tell you. Most sofas come apart in two."]),
      contact(),
    ],
    about: [
      hero("Made by people you can visit", "The workshop is in Ajah, the showroom is in Lekki, and the kettle is on in both.", "Plan a visit", "photo-1618220179428-22790b461013", "/contact"),
      story("How a chair is made", "<p>Hardwood is dried for weeks before it is cut, so joints stay tight when the rains come. Seats are webbed by hand, then sat on by whoever is nearest until it feels right.</p>"),
      services(["Made to order", "Your size, your fabric, your legs. We draw it before we cut it.", "photo-1598300042247-d088f8ab3a91"], ["Room planning", "Send a photo and measurements and we lay the room out for you.", "photo-1618220179428-22790b461013"], ["Re-upholstery", "Good frame, tired fabric. We bring it back.", "photo-1540574163026-643ea20ade25"]),
      gallery("Rooms we like", ["photo-1586023492125-27b2c045efd7", "Ada armchair in mustard"], ["photo-1618220179428-22790b461013", "Low unit with plants"], ["photo-1615066390971-03e4e1c36ddf", "Table for six"], ["photo-1505693416388-ac5ce068fe85", "Buttoned headboard"], ["photo-1493663284031-b7e3aefcae8e", "Grey three-seater by the window"], ["photo-1513506003901-1e6a229e2d15", "Bell pendant on teal"]),
    ],
    contact: [hero("Come and sit down", "Free parking behind the showroom. Bring your measurements and a photo of the room.", "Send a message", "photo-1540574163026-643ea20ade25", "#contact"), contact(true)],
    shop: () =>
      shop(
        [["living-room", "Living room"], ["dining", "Dining"], ["bedroom", "Bedroom"], ["lighting", "Lighting"]],
        [
          product("ada-armchair", "Ada armchair", "living-room", 145000, ["A deep seat with arms at the right height for a book.", "", "Width: 76cm", "Deep: 82cm", "Tall: 88cm", "Material: Fabric", "Pin: 53%, 45%"], ["photo-1586023492125-27b2c045efd7", "photo-1618220179428-22790b461013"], { featured: true, options: [[{ Fabric: "Mustard", Legs: "Black" }, 3], [{ Fabric: "Mustard", Legs: "Oak" }, 2], [{ Fabric: "Grey", Legs: "Black" }, 4], [{ Fabric: "Grey", Legs: "Oak" }, 0], [{ Fabric: "Teal", Legs: "Black" }, 1], [{ Fabric: "Teal", Legs: "Oak" }, 2]] }),
          product("bola-sofa", "Bola three-seater", "living-room", 480000, ["Velvet that does not show every sit.", "", "Width: 210cm", "Deep: 92cm", "Tall: 82cm", "Material: Velvet"], ["photo-1555041469-a586c61ea9bc"], { featured: true, compare: 540000 }),
          product("tunde-sofa", "Tunde sofa", "living-room", 620000, ["Leather that looks better in its fifth year.", "", "Width: 220cm", "Deep: 95cm", "Tall: 80cm", "Material: Leather"], ["photo-1540574163026-643ea20ade25"], { featured: true }),
          product("low-media-unit", "Low media unit", "living-room", 210000, ["Hides the wires and holds the decoder.", "", "Width: 160cm", "Deep: 40cm", "Tall: 48cm", "Material: Wood", "Pin: 80%, 56%"], ["photo-1618220179428-22790b461013"], { featured: true }),
          product("study-chair", "Study chair", "dining", 65000, ["Shaped for a long evening of work.", "", "Width: 58cm", "Deep: 60cm", "Tall: 96cm", "Material: Fabric"], ["photo-1598300042247-d088f8ab3a91"], { featured: true }),
          product("shell-chair", "Shell chair", "dining", 48000, ["Wipes clean, stacks nowhere, suits everything.", "", "Width: 49cm", "Deep: 53cm", "Tall: 82cm", "Material: Moulded"], ["photo-1592078615290-033ee584e267"], { featured: true }),
          product("table-for-six", "Table for six", "dining", 390000, ["Solid top, black frame, room for elbows.", "", "Width: 200cm", "Deep: 95cm", "Tall: 76cm", "Material: Wood"], ["photo-1615066390971-03e4e1c36ddf"]),
          product("buttoned-bed", "Buttoned bed", "bedroom", 460000, ["A tall headboard to lean on, king size.", "", "Width: 196cm", "Deep: 215cm", "Tall: 140cm", "Material: Fabric"], ["photo-1505693416388-ac5ce068fe85"]),
          product("bedside-unit", "Bedside unit", "bedroom", 72000, ["Two shelves for the books you mean to finish.", "", "Width: 60cm", "Deep: 35cm", "Tall: 62cm", "Material: Wood"], ["photo-1532372320572-cda25653a26d"]),
          product("reading-lamp", "Reading lamp", "lighting", 38000, ["Turns, tilts and stays where you leave it.", "", "Tall: 45cm", "Material: Steel", "Bulb: E27"], ["photo-1507473885765-e6ed057f782c"]),
          product("bell-pendant", "Bell pendant", "lighting", 29500, ["Hang one over the table or three over the counter.", "", "Width: 36cm", "Tall: 28cm", "Material: Steel", "Bulb: E27"], ["photo-1513506003901-1e6a229e2d15"], { featured: true }),
        ],
        { pickupNote: "Collect from the Lekki showroom. Bring a van for sofas.", deliveryFeeKobo: 1500000 },
      ),
  },
  t23: {
    profile: {
      business_name: "Wúrà & Co",
      tagline: "Jewellery, watches and bags on Victoria Island.",
      description: "Jewellery and accessories.",
      address: "5 Akin Adesola Street, Victoria Island, Lagos",
      phone: "+234 803 555 0123",
      email: "hello@wuraandco.example",
      whatsapp: "+2348035550123",
      socials: { instagram: "https://instagram.com", hours: "Tue to Sat · 10:00 to 18:00\nSunday and Monday · Closed" },
    },
    home: [
      hero("Worth keeping in the family", "Gold, stones and leather, picked to be handed down with their stories.", "See the cabinet", "photo-1535632066927-ab7c9ab60908"),
      values("photo-1611652022419-a9419f74343d", ["The metal is named", "Solid, plated or filled. It is written on every piece."], ["Resized once, free", "Rings bought here are resized once within the year."], ["Cleaned for life", "Bring it in and we clean it while you wait."]),
      faq("Quiet questions", ["How do I find a ring size?", "Borrow a ring they wear and measure across the inside in millimetres. Send us the number."], ["Can you engrave anything?", "Rings, hoops and watch backs. Type the words on the product page and we add them before it leaves."], ["How do I care for plated pieces?", "Keep them away from perfume and water, and wipe them after wearing."], ["Can I pay in parts?", "Yes, in two halves over 30 days. Ask in the shop."]),
      contact(),
    ],
    about: [
      hero("Three generations at one bench", "My grandmother traded beads in Ìbàdàn. We still weigh gold on her scale.", "Visit us", "photo-1617038220319-276d3cfab638", "/contact"),
      story("What we look for", "<p>A piece should survive being worn. So we choose clasps that hold, settings that do not catch on lace and leather that softens instead of peeling.</p><p>If we would not give it to a daughter, it does not go in the cabinet.</p>"),
      services(["Made for you", "Bring a sketch, a stone or an old ring. We draw it with you.", "photo-1605100804763-247f67b3557e"], ["Engraving", "Up to twelve letters, inside a band or on a clasp.", "photo-1617038220319-276d3cfab638"], ["Repair and restringing", "Broken clasps, lost stones and beads on tired thread.", "photo-1515562141207-7a88fb7ce338"]),
      gallery("From the cabinet", ["photo-1535632066927-ab7c9ab60908", "Blue stone drops"], ["photo-1617038220319-276d3cfab638", "Twisted hoops"], ["photo-1605100804763-247f67b3557e", "Solitaire ring"], ["photo-1611652022419-a9419f74343d", "Fine chains, worn together"], ["photo-1594223274512-ad4803739b7c", "Teal top-handle"], ["photo-1524592094714-0f0654e20314", "Dress watch"]),
    ],
    contact: [hero("Ring the bell, we will open", "Appointments are quieter, and there is time for the whole cabinet.", "Send a message", "photo-1515562141207-7a88fb7ce338", "#contact"), contact(true)],
    shop: () =>
      shop(
        [["rings", "Rings"], ["earrings", "Earrings"], ["necklaces-bracelets", "Necklaces and bracelets"], ["watches", "Watches"], ["bags", "Bags"]],
        [
          product("blue-stone-drops", "Blue stone drops", "earrings", 76000, ["Deep blue pear stones in a clear halo. They move when you laugh.", "", "Metal: Rhodium-plated brass", "Occasion: To marry", "Stone: Blue crystal", "Length: 5.2cm"], ["photo-1535632066927-ab7c9ab60908"], { featured: true, options: [[{ Fastening: "Hook" }, 2], [{ Fastening: "Stud" }, 4], [{ Fastening: "Clip" }, 1]] }),
          product("twisted-hoops", "Twisted hoops", "earrings", 64000, ["Small, heavy and good every day.", "", "Metal: 18k gold filled", "Occasion: To wear daily", "Width: 1.8cm", "Engraving: up to 12 letters"], ["photo-1617038220319-276d3cfab638"], { featured: true }),
          product("solitaire-ring", "Solitaire ring", "rings", 92000, ["One round stone, a split band and nothing else to say.", "", "Metal: Sterling silver with rose gold", "Occasion: To propose", "Stone: Cubic zirconia", "Engraving: up to 12 letters"], ["photo-1605100804763-247f67b3557e"], { featured: true, options: [[{ Size: "15mm" }, 2], [{ Size: "16mm" }, 3], [{ Size: "17mm" }, 3], [{ Size: "18mm" }, 0]] }),
          product("vine-bracelet", "Vine bracelet", "necklaces-bracelets", 48500, ["A thin band of leaves that catches the light.", "", "Metal: Rose gold plated", "Occasion: To say thank you", "Length: 17cm"], ["photo-1611591437281-460bfbe1220a"], { featured: true }),
          product("dress-watch", "Dress watch", "watches", 135000, ["A plain white face that never dates.", "", "Metal: Rose gold plated steel", "Occasion: To say thank you, To marry", "Strap: Leather", "Engraving: up to 12 letters"], ["photo-1524592094714-0f0654e20314"], { featured: true, compare: 152000 }),
          product("woven-bag", "Woven leather bag", "bags", 88000, ["Hand-woven strips on a chain that sits flat.", "", "Material: Cowhide leather", "Occasion: To wear daily", "Width: 34cm"], ["photo-1598532163257-ae3c6b2524b6"], { featured: true }),
          product("fine-chains", "Fine chains", "necklaces-bracelets", 57000, ["Two chains, already spaced so they do not knot.", "", "Metal: 18k gold filled", "Occasion: To wear daily, To say thank you", "Length: 38cm and 45cm"], ["photo-1611652022419-a9419f74343d"], { featured: true }),
          product("pearl-strand", "Pearl strand", "necklaces-bracelets", 118000, ["Freshwater pearls, knotted one by one.", "", "Metal: Silver clasp", "Occasion: To marry", "Length: 45cm"], ["photo-1515562141207-7a88fb7ce338"], { featured: true }),
          product("blue-heart-drops", "Blue heart drops", "earrings", 27000, ["A small present that does not look small.", "", "Metal: Gold-plated silver", "Occasion: To say thank you", "Length: 3cm"], ["photo-1630019852942-f89202989a59"], { featured: true }),
          product("teal-top-handle", "Teal top-handle", "bags", 96000, ["Structured, with a clasp that closes like a door.", "", "Material: Grained leather", "Occasion: To wear daily", "Width: 28cm"], ["photo-1594223274512-ad4803739b7c"], { options: [[{}, 0]] }),
        ],
        { pickupNote: "Collect by appointment, Tue to Sat.", deliveryFeeKobo: 400000 },
      ),
  },
  t24: {
    profile: {
      business_name: "Wrapped",
      tagline: "Toys and gifts, wrapped and sent.",
      description: "Gift and toy shop.",
      address: "31 Allen Avenue, Ikeja, Lagos",
      phone: "+234 803 555 0124",
      email: "hello@wrapped.example",
      whatsapp: "+2348035550124",
      socials: { instagram: "https://instagram.com", tiktok: "https://tiktok.com", hours: "Mon to Sat · 09:00 to 19:00\nSunday · 12:00 to 17:00" },
    },
    home: [
      hero("Be the best gift there", "Tell us who it is for. We wrap it, write the card and send it.", "Find a gift", "photo-1549465220-1a8b9238cd48"),
      values("photo-1530103862676-de8c9debad1d", ["Wrapping is included", "Four papers and a ribbon, tied by hand."], ["Your words on the card", "Type the message at checkout and we write it out."], ["Sent to them, not you", "Put their address in and we keep the receipt out of the box."]),
      faq("Quick questions", ["Can it arrive on the exact day?", "Yes, within Lagos, if you order two days ahead. Put the date in the order notes."], ["Will they see the price?", "No. The receipt goes to you by email."], ["Can I mix my own box?", "Yes. Add what you like to the bag and tell us it is one box."], ["What if they already have it?", "Unopened toys can be swapped within 14 days."]),
      contact(),
    ],
    about: [
      hero("We take presents seriously", "Everyone remembers one gift from when they were small. We would like to sell you that one.", "Find a gift", "photo-1512909006721-3d6018887383"),
      story("How we choose toys", "<p>We give each toy to a real child for an afternoon. If it is still being played with after lunch, we order more.</p>"),
      ways("What are you celebrating?", "Start from the day, not the shelf.", ["A birthday", "Balloons, cake candles and something with wheels.", "Shop birthdays", "photo-1464349095431-e9a21285b5f3"], ["A new baby", "Soft things, wooden things and something for the parents.", "Shop first toys", "photo-1535572290543-960a8046f5af"], ["Just because", "The best kind. Small, wrapped and unexpected.", "Shop little gifts", "photo-1513201099705-a9746e1e201f"]),
      gallery("Fresh off the ribbon table", ["photo-1549465220-1a8b9238cd48", "Pink paper, gold ribbon"], ["photo-1513201099705-a9746e1e201f", "Kraft paper with a pink bow"], ["photo-1513885535751-8b9238bd345a", "Red box, white string"], ["photo-1596461404969-9ae70f2830c1", "Wooden train, set up"], ["photo-1556012018-50c5c0da73bf", "The bear with the bow"], ["photo-1464349095431-e9a21285b5f3", "Cake day"]),
    ],
    contact: [hero("Stuck for an idea?", "Tell us their age and one thing they love. We will send back three ideas.", "Send a message", "photo-1513885535751-8b9238bd345a", "#contact"), contact(true)],
    shop: () =>
      shop(
        [["toys", "Toys"], ["soft-toys", "Soft toys"], ["gift-boxes", "Gift boxes"], ["party", "Party"]],
        [
          product("walk-along-robot", "Walk-along robot", "toys", 24000, ["Wind it up and it marches off the table.", "", "Age: 3 to 5", "Material: Tin", "Gift card: yes"], ["photo-1563396983906-b3795482a59a"], { featured: true, options: [[{ Wrap: "Pink" }, 5], [{ Wrap: "Gold" }, 5], [{ Wrap: "Teal" }, 5], [{ Wrap: "Plain" }, 5]] }),
          product("wooden-train", "Wooden train", "toys", 16500, ["Track, bridge and two engines that never need batteries.", "", "Age: 3 to 5", "Material: Beech wood", "Gift card: yes"], ["photo-1596461404969-9ae70f2830c1"], { featured: true, options: [[{ Wrap: "Pink" }, 4], [{ Wrap: "Gold" }, 4], [{ Wrap: "Teal" }, 4], [{ Wrap: "Plain" }, 4]] }),
          product("big-brown-bear", "Big brown bear", "soft-toys", 21000, ["Goggles on, scarf on, ready to be dragged everywhere.", "", "Age: All ages", "Tall: 40cm", "Gift card: yes"], ["photo-1530325553241-4f6e7690cf36"], { featured: true }),
          product("bow-bear", "Bear with a bow", "soft-toys", 14500, ["Soft enough for a cot, with a stitched nose.", "", "Age: 0 to 2", "Tall: 28cm", "Gift card: yes"], ["photo-1556012018-50c5c0da73bf"], { featured: true }),
          product("letter-blocks", "Letter blocks", "toys", 9500, ["Twenty-six letters and a very loud tower.", "", "Age: 0 to 2", "Pieces: 30", "Material: Wood"], ["photo-1535572290543-960a8046f5af"], { featured: true }),
          product("birthday-box", "Birthday box", "gift-boxes", 35000, ["Sweets, balloons, a candle and a teddy, packed so it opens well.", "", "Age: 6 to 9", "Inside: Sweets, balloons, a candle and a teddy", "Gift card: yes"], ["photo-1513885535751-8b9238bd345a", "photo-1530103862676-de8c9debad1d"], { featured: true, options: [[{ Wrap: "Pink" }, 6], [{ Wrap: "Gold" }, 6], [{ Wrap: "Teal" }, 2], [{ Wrap: "Plain" }, 0]] }),
          product("chocolate-box", "Box of chocolates", "gift-boxes", 18000, ["Twenty filled chocolates for a grown-up who says they want nothing.", "", "Age: 10 and up", "Pieces: 20", "Gift card: yes"], ["photo-1481391319762-47dff72954d9"], { featured: true, compare: 21000 }),
          product("balloon-bunch", "Balloon bunch", "party", 12000, ["Twelve metallic balloons, filled and tied.", "", "Age: All ages", "Pieces: 12"], ["photo-1530103862676-de8c9debad1d"], { featured: true }),
          product("celebration-cake", "Celebration cake", "party", 28500, ["Four layers, buttercream and more sprinkles than you need.", "", "Age: All ages", "Serves: 12", "Gift card: yes"], ["photo-1464349095431-e9a21285b5f3"], { options: [[{}, 0]] }),
        ],
        { pickupNote: "Collect from Allen Avenue, wrapped and ready.", deliveryFeeKobo: 200000 },
      ),
  },
};

/** The sample site for a glass design, or null for any other design. */
export function glassSite(templateKey: string, base: TemplateProps): TemplateProps | null {
  const s = SAMPLES[templateKey];
  if (!s) return null;
  const name = s.profile.business_name;
  const page = (title: string, sections: Section[]): PageData => ({ seo: { title, description: "" }, sections });
  return {
    ...base,
    profile: { ...base.profile, ...s.profile },
    pages: { home: page(name, s.home), about: page(`About ${name}`, s.about), contact: page(`Contact ${name}`, s.contact) },
  };
}

export const GLASS_SHOPS: Record<string, () => ShopData> = Object.fromEntries(Object.entries(SAMPLES).map(([key, s]) => [key, s.shop]));
