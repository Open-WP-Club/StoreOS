export const en = {
  'misc.loadFailed': 'Failed to load {0}. Please try again.',
  'misc.invalidCredentials':
    'Invalid credentials – check the store keys in Setup ({0} not loaded).',
  'misc.dayAgo': '{0} day{1} ago',
  'misc.hourAgo': '{0} hour{1} ago',
  'misc.minuteAgo': '{0} minute{1} ago',
  'misc.categoryIsMissingInThe': 'Category "{0}" is missing in the target and was skipped',
  'misc.attributeDoesNotExistIn':
    'Attribute "{0}" does not exist in the target; copied as a custom attribute',
  'misc.groupedProductChildrenAreNot': 'Grouped product children are not copied',
  'misc.downloadableFilesAreNotCopied': 'Downloadable files are not copied',
  'misc.categoryParentIsNotIn':
    'Category "{0}": parent #{1} is not in the source list; created top-level',
  'misc.categoryParentCycleDetectedCreated':
    'Category "{0}": parent cycle detected; created top-level',
  'misc.categoryNotCreatedItsParent': 'Category "{0}" not created: its parent failed',
  'misc.categoryRestrictionHasNoMatch':
    'Category restriction #{0} has no match in the target and was dropped',
  'misc.productRestrictionsAreNotCopied':
    'Product restrictions are not copied (product ids differ per store)',
  'misc.batchRequestFailed': 'Batch request failed',
  'misc.couldNotReadSourceCategories': 'Could not read source categories ({0}); hierarchy not kept',
  'misc.productLinksOfUpdatesFailed': 'Product links: {0} of {1} updates failed',
  'misc.couldNotReadCategoriesOr': 'Could not read categories or coupons from the stores',
  'misc.duplicateSkuInFile': 'Duplicate SKU in file',
  'misc.nameIsRequiredToCreate': 'Name is required to create a product',
  'misc.nameIsRequired': 'Name is required',
  'misc.chooseAValidTopic': 'Choose a valid topic',
  'misc.deliveryUrlMustBeA': 'Delivery URL must be a plain https:// URL',
  'misc.secretMustBeAtLeast': 'Secret must be at least 8 characters',
  'misc.selected': ' selected',
  'misc.prefixCanOnlyContainLetters': 'Prefix can only contain letters, numbers, and hyphens',
  'misc.discountAmountIsRequired': 'Discount amount is required',
  'misc.discountAmountMustBeA': 'Discount amount must be a positive number',
  'misc.percentageDiscountMustBeBetween': 'Percentage discount must be between 1 and 100',
  'misc.expiryDateMustBeIn': 'Expiry date must be in the future',
  'misc.usageLimitMustBeA': 'Usage limit must be a positive whole number',
  'misc.usageLimitPerUserMust': 'Usage limit per user must be a positive whole number',
  'misc.minimumSpendMustBeA': 'Minimum spend must be a positive number',
  'misc.maximumSpendMustBeA': 'Maximum spend must be a positive number',
  'misc.maximumSpendMustBeGreater': 'Maximum spend must be greater than minimum spend',
  'misc.couponCodeIsRequired': 'Coupon code is required',
  'misc.couponCodeMustBeAt': 'Coupon code must be at least 3 characters',
  'misc.couponCodeCanOnlyContain': 'Coupon code can only contain letters, numbers, and hyphens',
};

export const bg: Record<keyof typeof en, string> = {
  'misc.loadFailed': 'Неуспешно зареждане ({0}). Опитайте отново.',
  'misc.invalidCredentials': 'Невалидни ключове – проверете ги в Настройка (не са заредени: {0}).',
  'misc.dayAgo': 'преди {0} дни',
  'misc.hourAgo': 'преди {0} ч.',
  'misc.minuteAgo': 'преди {0} мин.',
  'misc.categoryIsMissingInThe': 'Категорията „{0}“ липсва в целевия магазин и е пропусната',
  'misc.attributeDoesNotExistIn':
    'Атрибутът „{0}“ не съществува в целевия магазин; копиран е като собствен',
  'misc.groupedProductChildrenAreNot': 'Продуктите в групата не се копират',
  'misc.downloadableFilesAreNotCopied': 'Файловете за изтегляне не се копират',
  'misc.categoryParentIsNotIn':
    'Категория „{0}“: родител №{1} липсва в източника; създадена е на най-горно ниво',
  'misc.categoryParentCycleDetectedCreated':
    'Категория „{0}“: открит е цикъл в родителите; създадена е на най-горно ниво',
  'misc.categoryNotCreatedItsParent': 'Категория „{0}“ не е създадена: родителят ѝ не успя',
  'misc.categoryRestrictionHasNoMatch':
    'Ограничението по категория №{0} няма съответствие в целевия магазин и е премахнато',
  'misc.productRestrictionsAreNotCopied':
    'Ограниченията по продукти не се копират (ID-тата са различни за всеки магазин)',
  'misc.batchRequestFailed': 'Пакетната заявка е неуспешна',
  'misc.couldNotReadSourceCategories':
    'Категориите на източника не можаха да се прочетат ({0}); йерархията не е запазена',
  'misc.productLinksOfUpdatesFailed': 'Връзки между продукти: {0} от {1} неуспешни',
  'misc.couldNotReadCategoriesOr':
    'Категориите или купоните на магазините не можаха да се прочетат',
  'misc.duplicateSkuInFile': 'Повтарящ се SKU във файла',
  'misc.nameIsRequiredToCreate': 'За създаване на продукт е нужно име',
  'misc.nameIsRequired': 'Името е задължително',
  'misc.chooseAValidTopic': 'Изберете валидна тема',
  'misc.deliveryUrlMustBeA': 'Адресът за доставка трябва да е https:// URL',
  'misc.secretMustBeAtLeast': 'Тайният ключ трябва да е поне 8 знака',
  'misc.selected': ' избрани',
  'misc.prefixCanOnlyContainLetters': 'Префиксът може да съдържа само букви, цифри и тирета',
  'misc.discountAmountIsRequired': 'Сумата на отстъпката е задължителна',
  'misc.discountAmountMustBeA': 'Сумата на отстъпката трябва да е положително число',
  'misc.percentageDiscountMustBeBetween': 'Процентната отстъпка трябва да е между 1 и 100',
  'misc.expiryDateMustBeIn': 'Датата на изтичане трябва да е в бъдещето',
  'misc.usageLimitMustBeA': 'Лимитът на използване трябва да е положително цяло число',
  'misc.usageLimitPerUserMust': 'Лимитът на клиент трябва да е положително цяло число',
  'misc.minimumSpendMustBeA': 'Минималната сума трябва да е положително число',
  'misc.maximumSpendMustBeA': 'Максималната сума трябва да е положително число',
  'misc.maximumSpendMustBeGreater': 'Максималната сума трябва да е по-голяма от минималната',
  'misc.couponCodeIsRequired': 'Кодът на купона е задължителен',
  'misc.couponCodeMustBeAt': 'Кодът трябва да е поне 3 знака',
  'misc.couponCodeCanOnlyContain': 'Кодът може да съдържа само букви, цифри и тирета',
};
