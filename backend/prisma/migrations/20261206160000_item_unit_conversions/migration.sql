-- CreateTable
CREATE TABLE `item_unit_conversions` (
    `id` VARCHAR(191) NOT NULL,
    `storeId` VARCHAR(191) NOT NULL,
    `normalisedItemName` VARCHAR(191) NOT NULL,
    `unitName` VARCHAR(191) NOT NULL,
    `multiplier` DECIMAL(12, 3) NOT NULL,
    `baseUnit` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `item_unit_conversions_storeId_normalisedItemName_idx`(`storeId`, `normalisedItemName`),
    UNIQUE INDEX `item_unit_conversions_storeId_normalisedItemName_unitName_key`(`storeId`, `normalisedItemName`, `unitName`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `item_unit_conversions` ADD CONSTRAINT `item_unit_conversions_storeId_fkey` FOREIGN KEY (`storeId`) REFERENCES `stores`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
