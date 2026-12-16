export type { InventoryComponentOptions } from './inventorySchema';
export { inventoryComponent } from './inventoryFactory';
export { addItem, removeItem, countItem, hasItem, moveItem } from './inventoryBag';
export { transferItem } from './inventoryTransfer';
export { equipItem, unequipItem, equipped } from './inventoryEquipment';
