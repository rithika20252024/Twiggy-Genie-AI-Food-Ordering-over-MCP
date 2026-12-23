import { PrismaClient } from "@prisma/client";
import { readFileSync } from "fs";
import { join } from "path";

// Use the direct (non-pooled) connection for seeding — required by Neon
const prisma = new PrismaClient({
  datasources: {
    db: {
      url: process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL,
    },
  },
});

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

async function main() {
  const dataDir = join(__dirname, "../../../data");

  console.log("Reading dataset files...");
  const restaurants: RawRestaurant[] = JSON.parse(
    readFileSync(join(dataDir, "restaurants.json"), "utf-8")
  );
  const dishes: RawDish[] = JSON.parse(
    readFileSync(join(dataDir, "dishes.json"), "utf-8")
  );

  console.log(`Seeding ${restaurants.length} restaurants...`);
  let restaurantCount = 0;
  for (const r of restaurants) {
    await prisma.restaurant.upsert({
      where: { id: r.id },
      update: {
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        description: r.description,
        lat: r.lat,
        lng: r.lng,
        rating: r.rating,
        openHours: r.open_hours,
        isOpen: r.is_open,
        priceBand: r.price_band,
      },
      create: {
        id: r.id,
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        description: r.description,
        lat: r.lat,
        lng: r.lng,
        rating: r.rating,
        openHours: r.open_hours,
        isOpen: r.is_open,
        priceBand: r.price_band,
      },
    });
    restaurantCount++;
    if (restaurantCount % 20 === 0) {
      console.log(`  ${restaurantCount}/${restaurants.length} restaurants seeded`);
    }
  }
  console.log(`✓ ${restaurantCount} restaurants seeded`);

  console.log(`Seeding ${dishes.length} dishes...`);
  let dishCount = 0;
  for (const d of dishes) {
    await prisma.dish.upsert({
      where: { id: d.id },
      update: {
        restaurantId: d.restaurant_id,
        name: d.name,
        vegType: d.veg_type,
        jainFriendly: d.jain_friendly,
        spiceLevel: d.spice_level,
        allergens: d.allergens,
        price: d.price,
        prepMinutes: d.prep_minutes,
        rating: d.rating,
      },
      create: {
        id: d.id,
        restaurantId: d.restaurant_id,
        name: d.name,
        vegType: d.veg_type,
        jainFriendly: d.jain_friendly,
        spiceLevel: d.spice_level,
        allergens: d.allergens,
        price: d.price,
        prepMinutes: d.prep_minutes,
        rating: d.rating,
      },
    });
    dishCount++;
    if (dishCount % 500 === 0) {
      console.log(`  ${dishCount}/${dishes.length} dishes seeded`);
    }
  }
  console.log(`✓ ${dishCount} dishes seeded`);

  console.log("Seed complete!");
}

main()
  .catch((e) => {
    console.error("Seed failed:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
