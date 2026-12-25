import 'dotenv/config';
import bcrypt from 'bcrypt';
import { PrismaClient, AdminRole } from '@prisma/client';

const prisma = new PrismaClient({
  datasources: {
    db: {
      url: process.env.DIRECT_URL,
    },
  },
});

async function main() {
  const shopSlug = process.env.SHOP_SLUG || 'main-shop';
  const shopName = process.env.SEED_SHOP_NAME || 'PrintFlow Print Shop';
  const shopEmail = process.env.SEED_SHOP_EMAIL || 'shop@example.com';
  const shopPhone = process.env.SEED_SHOP_PHONE || '+910000000000';

  const shop = await prisma.shop.upsert({
    where: { slug: shopSlug },
    update: {},
    create: {
      slug: shopSlug,
      name: shopName,
      email: shopEmail,
      phone: shopPhone,
      address: 'Update shop address in Admin Settings',
      businessHours: 'Mon-Sat: 9:00 AM - 8:30 PM',
      pickupInstructions: 'Please bring your Order ID when collecting your printouts.',
      supportsMixedPrint: false,
      maxFileSizeMb: 50,
      maxFilesPerOrder: 10,
      completedRetentionHours: 48,
      cancelledRetentionHours: 48,
      defaultQuoteValidityHours: 72,
    },
  });

  // Seed default non-priced binding option ("NONE") so customer forms have an explicit no-binding choice
  await prisma.bindingOption.upsert({
    where: { shopId_code: { shopId: shop.id, code: 'NONE' } },
    update: {},
    create: {
      shopId: shop.id,
      code: 'NONE',
      label: 'No Binding',
      pricePerCopyPaise: 0,
      isActive: true,
      sortOrder: 0,
    },
  });

  const ownerEmail = process.env.SEED_OWNER_EMAIL;
  const ownerPassword = process.env.SEED_OWNER_PASSWORD;
  const ownerName = process.env.SEED_OWNER_NAME || 'Shop Owner';

  if (ownerEmail && ownerPassword) {
    const existingOwner = await prisma.adminUser.findUnique({
      where: { shopId_email: { shopId: shop.id, email: ownerEmail.toLowerCase() } },
    });

    if (!existingOwner) {
      const passwordHash = await bcrypt.hash(ownerPassword, 12);
      await prisma.adminUser.create({
        data: {
          shopId: shop.id,
          name: ownerName,
          email: ownerEmail.toLowerCase(),
          passwordHash,
          role: AdminRole.OWNER,
          isActive: true,
        },
      });
      console.log(`Seeded initial OWNER admin: ${ownerEmail.toLowerCase()}`);
    }
  } else {
    console.log('Skipped initial admin creation (SEED_OWNER_EMAIL / SEED_OWNER_PASSWORD not set).');
  }

  console.log(`Bootstrap seed complete for shop "${shop.slug}" (retention: ${shop.completedRetentionHours}h).`);
}

main()
  .catch((error) => {
    console.error('Seed failed:', error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
