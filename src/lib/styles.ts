export type ItemImpact = "Must-Have" | "High Impact" | "Finishing Touch";

export interface ShoppingItem {
  name: string;
  category: string;
  priceRange: string;
  searchQuery: string;
  placement?: string;
  impact?: ItemImpact;
  whyItWorks?: string;
}

export interface RoomStyle {
  id: string;
  name: string;
  shortName: string;
  badge?: string;
  tagline: string;
  estimatedBudget: string;
  palette: [string, string, string, string];
  prompt: string;
  demoImage: string;
  previewFilter: string;
  shoppingItems: ShoppingItem[];
}

export const ROOM_TYPES = [
  { id: "studio", label: "Studio / 원룸" },
  { id: "bedroom", label: "Bedroom" },
  { id: "living", label: "Living Room" },
  { id: "office", label: "Home Office" },
] as const;

export type RoomTypeId = (typeof ROOM_TYPES)[number]["id"];

export const ROOM_STYLES: RoomStyle[] = [
  {
    id: "japandi",
    name: "Japandi Minimal",
    shortName: "Japandi",
    badge: "Most Viral",
    tagline: "Warm oak, oatmeal linen, paper lantern glow, clutter-free zen.",
    estimatedBudget: "$320 – $580 DIY",
    palette: ["#F5F0E8", "#D4B895", "#7B8471", "#2E2A25"],
    demoImage: "/samples/room-japandi.png",
    previewFilter: "sepia(0.18) saturate(0.88) brightness(1.06) contrast(0.96)",
    prompt:
      "Redesign this exact room in Japandi Minimal interior style. Keep the exact same room layout, walls, window position, ceiling, floor perspective, and camera angle. Replace clutter and dated furniture with low-profile warm oak wood furniture, crisp oatmeal linen bedding, a rice-paper Akari pendant lamp casting warm 2700K golden glow, sheer linen curtains, subtle framed minimalist line art, and one sculptural olive tree plant. Photorealistic architectural digest photography, natural daylight mixed with warm ambient lamp light, ultra-clean.",
    shoppingItems: [
      {
        name: "Rice Paper Pendant / Floor Lamp (2700K Warm Bulb)",
        category: "Lighting",
        priceRange: "$35 – $65",
        searchQuery: "akari rice paper floor lamp warm",
      },
      {
        name: "Washed Oatmeal Linen Duvet Cover Set",
        category: "Textiles",
        priceRange: "$75 – $130",
        searchQuery: "oatmeal washed linen duvet cover",
      },
      {
        name: "Low-Profile Oak Bedside / Desk Organizer",
        category: "Furniture",
        priceRange: "$45 – $90",
        searchQuery: "minimalist oak wood desk shelf",
      },
      {
        name: "Textured Cream Wool Area Rug (5x7)",
        category: "Flooring",
        priceRange: "$90 – $160",
        searchQuery: "cream boucle minimalist area rug",
      },
    ],
  },
  {
    id: "gaming",
    name: "Cozy Cyber Gaming",
    shortName: "Gaming",
    badge: "TikTok Hit",
    tagline: "Wood acoustic slats, warm-violet LED bias lighting, dark matte desk.",
    estimatedBudget: "$280 – $520 DIY",
    palette: ["#12131E", "#7C3AED", "#22D3EE", "#A16207"],
    demoImage: "/samples/room-gaming.png",
    previewFilter: "contrast(1.16) saturate(1.32) hue-rotate(-14deg) brightness(0.88)",
    prompt:
      "Redesign this exact room into a sleek, cozy high-end Gaming & Creator Studio. Keep the exact same room layout, window position, walls, floor perspective, and camera angle. Transform the desk area with walnut wood acoustic wall panels, hidden warm amber and soft violet-cyan indirect LED bias lighting, clean cable-free matte black desk setup with floating shelf, ergonomic charcoal chair, dark charcoal bedding with subtle ambient floor strip lighting. Photorealistic moody architectural photography, crisp details.",
    shoppingItems: [
      {
        name: "Walnut Acoustic Wood Slat Wall Panels (4-Pack)",
        category: "Walls",
        priceRange: "$110 – $180",
        searchQuery: "walnut wood slat acoustic wall panels",
      },
      {
        name: "RGBIC Smart LED Light Strip + Monitor Light Bar",
        category: "Lighting",
        priceRange: "$45 – $80",
        searchQuery: "govee rgbic led strip desk monitor light bar",
      },
      {
        name: "Under-Desk Cable Management Tray + Matte Desk Mat",
        category: "Organization",
        priceRange: "$30 – $55",
        searchQuery: "under desk cable management tray wool felt desk mat",
      },
      {
        name: "Dark Charcoal Matte Bedding Set",
        category: "Textiles",
        priceRange: "$55 – $95",
        searchQuery: "charcoal matte microfiber cotton duvet cover",
      },
    ],
  },
  {
    id: "hotel",
    name: "5-Star Boutique Hotel",
    shortName: "Boutique Hotel",
    badge: "High ROI",
    tagline: "Crisp white hotel linens, warm brass sconces, rich walnut & plush textures.",
    estimatedBudget: "$450 – $800 DIY",
    palette: ["#FAF8F5", "#B58E58", "#3B2F2F", "#1E293B"],
    demoImage: "/samples/room-hotel.png",
    previewFilter: "contrast(1.08) saturate(1.06) sepia(0.12) brightness(1.02)",
    prompt:
      "Redesign this exact room into a luxurious 5-star Boutique Hotel suite. Preserve the exact room structure, walls, window placement, and camera angle. Add crisp triple-sheeted white hotel bedding with layered velvet throw pillows and taupe runner, warm brushed-brass wall sconces, dark walnut accent furniture, blackout drapery framing the window, large framed abstract canvas art, and soft recessed warm lighting. High-end luxury hospitality photography.",
    shoppingItems: [
      {
        name: "Plug-in Brushed Brass Wall Sconces (Pair)",
        category: "Lighting",
        priceRange: "$65 – $110",
        searchQuery: "plug in brass wall sconce warm modern",
      },
      {
        name: "Crisp 400-Thread White Hotel Bedding + Taupe Throw",
        category: "Textiles",
        priceRange: "$90 – $150",
        searchQuery: "luxury white cotton hotel duvet cover set",
      },
      {
        name: "Ceiling-to-Floor Linen Blackout Curtains",
        category: "Windows",
        priceRange: "$60 – $120",
        searchQuery: "beige linen pinch pleat blackout curtains",
      },
      {
        name: "Large Neutral Textured Abstract Canvas Art",
        category: "Decor",
        priceRange: "$70 – $140",
        searchQuery: "large neutral minimalist textured canvas wall art",
      },
    ],
  },
  {
    id: "parisian",
    name: "Sunlit Parisian Loft",
    shortName: "Parisian",
    tagline: "Cream wall molding, arched brass mirror, terracotta accents, soft morning light.",
    estimatedBudget: "$380 – $680 DIY",
    palette: ["#FDFBF7", "#E6D5C3", "#C67B5C", "#4A433D"],
    demoImage: "/samples/room-parisian.png",
    previewFilter: "sepia(0.15) brightness(1.08) saturate(1.12) contrast(0.95)",
    prompt:
      "Redesign this exact room in Sunlit Parisian Apartment style. Maintain the exact room geometry, window, walls, and camera perspective. Add delicate cream wainscoting wall molding, an ornate arched gold mirror leaning or hung on the wall, warm herringbone wood tone accents, terracotta and cream linen pillows, a vintage Persian-inspired muted rug, dried florals in a ceramic vase, and soft airy sheer curtains bathed in golden morning sunlight. Editorial interior photography.",
    shoppingItems: [
      {
        name: "Arched Gold Full-Length / Wall Mirror",
        category: "Decor",
        priceRange: "$85 – $150",
        searchQuery: "arched brass gold floor mirror parisian",
      },
      {
        name: "Peel-and-Stick Wall Molding Trim Kit",
        category: "Walls",
        priceRange: "$45 – $75",
        searchQuery: "peel and stick wainscoting wall molding kit",
      },
      {
        name: "Vintage Muted Terracotta Patterned Rug",
        category: "Flooring",
        priceRange: "$80 – $140",
        searchQuery: "vintage muted terracotta cream area rug",
      },
      {
        name: "Sheer Ivory Voile Window Curtains",
        category: "Windows",
        priceRange: "$30 – $55",
        searchQuery: "ivory sheer linen curtains",
      },
    ],
  },
  {
    id: "airbnb",
    name: "Superhost Airbnb",
    shortName: "Airbnb Pro",
    badge: "For Hosts",
    tagline: "Bright photogenic palette, statement greenery, designed to lift booking clicks.",
    estimatedBudget: "$300 – $550 DIY",
    palette: ["#FFFFFF", "#E8DFD3", "#4F775A", "#D97757"],
    demoImage: "/samples/room-airbnb.png",
    previewFilter: "brightness(1.1) contrast(1.04) saturate(1.12)",
    prompt:
      "Redesign this exact room to look like a top-1% Superhost Airbnb listing photo. Keep the exact room dimensions, window, walls, and camera perspective. Maximize brightness and perceived space: bright warm white walls, cohesive sage green and warm terracotta accent pillows, framed local art prints, tidy minimal coffee/work nook, lush faux monstera plant in a woven basket, and soft sunlit photography that pops as a thumbnail. Clean, inviting, magazine-quality real estate photography.",
    shoppingItems: [
      {
        name: "Woven Seagrass Basket + Tall Artificial Monstera",
        category: "Greenery",
        priceRange: "$55 – $95",
        searchQuery: "tall faux monstera plant woven basket",
      },
      {
        name: "Gallery Wall 3-Piece Framed Minimalist Print Set",
        category: "Decor",
        priceRange: "$50 – $90",
        searchQuery: "set of 3 framed minimalist botanical wall art",
      },
      {
        name: "Sage Green & Terracotta Textured Pillow Covers",
        category: "Textiles",
        priceRange: "$25 – $45",
        searchQuery: "sage green terracotta throw pillow covers",
      },
      {
        name: "Warm Wood Floating Shelf + Ceramic Lamp",
        category: "Lighting",
        priceRange: "$50 – $85",
        searchQuery: "minimalist ceramic table lamp warm beige",
      },
    ],
  },
  {
    id: "industrial",
    name: "Brooklyn Modern Loft",
    shortName: "Loft",
    tagline: "Warm brick texture, matte black metal, cognac leather & Edison amber glow.",
    estimatedBudget: "$360 – $650 DIY",
    palette: ["#272320", "#8B4A32", "#C07A4B", "#D6CFC7"],
    demoImage: "/samples/room-industrial.png",
    previewFilter: "contrast(1.14) sepia(0.24) brightness(0.93) saturate(1.08)",
    prompt:
      "Redesign this exact room in Modern Brooklyn Industrial Loft style. Keep the exact room layout, window position, walls, and camera angle. Introduce a tasteful warm weathered brick accent wall, matte black steel furniture frames, cognac leather accent chair or cushion, warm amber Edison bulb pendant lighting, reclaimed walnut desk surface, and crisp charcoal-and-ivory textiles. Atmospheric architectural photography with rich warm shadows.",
    shoppingItems: [
      {
        name: "Matte Black Edison Bulb Floor / Pendant Lamp",
        category: "Lighting",
        priceRange: "$45 – $85",
        searchQuery: "industrial matte black edison floor lamp warm",
      },
      {
        name: "Cognac Faux Leather Throw Pillows & Accent Chair",
        category: "Furniture",
        priceRange: "$90 – $190",
        searchQuery: "cognac leather accent chair modern industrial",
      },
      {
        name: "Black Metal & Walnut Floating Wall Shelves",
        category: "Storage",
        priceRange: "$40 – $75",
        searchQuery: "industrial black metal walnut wall shelves",
      },
      {
        name: "Charcoal Geometric Low-Pile Rug",
        category: "Flooring",
        priceRange: "$70 – $130",
        searchQuery: "charcoal ivory modern geometric rug",
      },
    ],
  },
];

export function getStyleById(id: string): RoomStyle {
  return ROOM_STYLES.find((s) => s.id === id) ?? ROOM_STYLES[0];
}
