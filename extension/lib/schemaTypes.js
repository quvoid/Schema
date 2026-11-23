// Schema.org knowledge base: type families, validation rules, and the
// page-type → schema playbook used for recommendations.

const ARTICLE = ['Article', 'BlogPosting', 'NewsArticle', 'TechArticle', 'ScholarlyArticle', 'Report',
  'SocialMediaPosting', 'LiveBlogPosting', 'OpinionNewsArticle', 'AnalysisNewsArticle', 'ReportageNewsArticle',
  'BackgroundNewsArticle', 'ReviewNewsArticle', 'AdvertiserContentArticle', 'SatiricalArticle', 'DiscussionForumPosting'];

const LOCAL_BUSINESS = ['LocalBusiness', 'Store', 'Restaurant', 'FoodEstablishment', 'ProfessionalService',
  'LegalService', 'Attorney', 'Notary', 'Dentist', 'Physician', 'MedicalClinic', 'MedicalBusiness', 'Hospital',
  'HealthAndBeautyBusiness', 'BeautySalon', 'DaySpa', 'HairSalon', 'NailSalon', 'TattooParlor', 'AutomotiveBusiness',
  'AutoRepair', 'AutoDealer', 'AutoBodyShop', 'HomeAndConstructionBusiness', 'Plumber', 'Electrician',
  'HVACBusiness', 'RoofingContractor', 'GeneralContractor', 'HousePainter', 'Locksmith', 'MovingCompany',
  'RealEstateAgent', 'FinancialService', 'AccountingService', 'BankOrCreditUnion', 'InsuranceAgency',
  'LodgingBusiness', 'Hotel', 'Motel', 'Resort', 'BedAndBreakfast', 'EntertainmentBusiness',
  'SportsActivityLocation', 'ExerciseGym', 'TravelAgency', 'ChildCare', 'DryCleaningOrLaundry',
  'EmploymentAgency', 'GovernmentOffice', 'CafeOrCoffeeShop', 'Bakery', 'BarOrPub', 'FastFoodRestaurant',
  'IceCreamShop', 'Winery', 'Brewery', 'ClothingStore', 'ElectronicsStore', 'FurnitureStore', 'HardwareStore',
  'JewelryStore', 'PetStore', 'ShoeStore', 'SportingGoodsStore', 'BookStore', 'GroceryStore', 'Pharmacy',
  'Optician', 'VeterinaryCare', 'AnimalShelter', 'Library', 'ShoppingCenter', 'SelfStorage', 'RecyclingCenter',
  'InternetCafe', 'EmergencyService', 'TouristInformationCenter', 'RadioStation', 'TelevisionStation'];

const ORGANIZATION = ['Organization', 'Corporation', 'NGO', 'EducationalOrganization', 'CollegeOrUniversity',
  'School', 'GovernmentOrganization', 'MedicalOrganization', 'NewsMediaOrganization', 'OnlineBusiness',
  'OnlineStore', 'SportsOrganization', 'SportsTeam', 'Airline', 'Consortium', 'LibrarySystem', 'PerformingGroup',
  'ResearchOrganization', 'WorkersUnion', 'FundingScheme', 'Project', ...LOCAL_BUSINESS];

export const FAMILY = {
  Article: ARTICLE,
  BlogPosting: ARTICLE,
  Organization: ORGANIZATION,
  LocalBusiness: LOCAL_BUSINESS,
  WebPage: ['WebPage', 'AboutPage', 'ContactPage', 'CollectionPage', 'ProfilePage', 'FAQPage', 'QAPage',
    'ItemPage', 'CheckoutPage', 'SearchResultsPage', 'MedicalWebPage', 'RealEstateListing', 'MediaGallery',
    'ImageGallery', 'VideoGallery'],
  CollectionPage: ['CollectionPage', 'MediaGallery', 'ImageGallery', 'VideoGallery'],
  Event: ['Event', 'BusinessEvent', 'EducationEvent', 'MusicEvent', 'SocialEvent', 'SportsEvent', 'TheaterEvent',
    'Festival', 'ExhibitionEvent', 'ComedyEvent', 'DanceEvent', 'FoodEvent', 'LiteraryEvent', 'SaleEvent',
    'ScreeningEvent', 'ChildrensEvent', 'CourseInstance', 'PublicationEvent', 'Hackathon', 'DeliveryEvent', 'EventSeries'],
  Product: ['Product', 'ProductGroup', 'IndividualProduct', 'ProductModel', 'SomeProducts', 'Vehicle', 'Car', 'Motorcycle'],
  Service: ['Service', 'FinancialProduct', 'BroadcastService', 'CableOrSatelliteService', 'GovernmentService',
    'TaxiService', 'FoodService', 'WebAPI', 'LoanOrCredit', 'BankAccount', 'InsuranceAgency'],
  SoftwareApplication: ['SoftwareApplication', 'WebApplication', 'MobileApplication', 'VideoGame'],
  Person: ['Person', 'Patient'],
};

export function normalizeType(t) {
  return String(t).trim().replace(/^https?:\/\/schema\.org\//i, '').replace(/^schema:/i, '');
}

/** Is required type `req` covered by any of the types found on the page? */
export function satisfied(req, foundTypes) {
  const accepted = FAMILY[req] || [req];
  return foundTypes.some((t) => accepted.includes(t));
}

/** Map a concrete type to the rule family used for validation. */
function ruleKey(type) {
  if (ARTICLE.includes(type)) return 'Article';
  if (LOCAL_BUSINESS.includes(type)) return 'LocalBusiness';
  if (ORGANIZATION.includes(type)) return 'Organization';
  if (FAMILY.Event.includes(type)) return 'Event';
  if (type === 'ProductGroup') return 'ProductGroup';
  if (FAMILY.Product.includes(type)) return 'Product';
  if (FAMILY.SoftwareApplication.includes(type)) return 'SoftwareApplication';
  return type;
}

// Required (error) vs recommended (warning) properties, based on Google's
// structured data guidelines where a rich result exists, schema.org otherwise.
// `anyOf` = at least one of these properties is required.
const RULES = {
  Article: { recommended: ['headline', 'image', 'datePublished', 'author'] },
  Product: { required: ['name'], anyOf: [['offers', 'review', 'aggregateRating']], anyOfNote: 'to be eligible for Google product rich results (a brand page with no on-site prices can skip this)', recommended: ['image', 'description', 'brand', 'sku'] },
  ProductGroup: { required: ['name'], anyOf: [['offers', 'review', 'aggregateRating']], anyOfNote: 'to be eligible for Google product rich results (a brand page with no on-site prices can skip this)', recommended: ['hasVariant', 'brand', 'image', 'description'] },
  Offer: { recommended: ['price', 'priceCurrency', 'availability'] },
  Organization: { required: ['name'], recommended: ['url', 'logo', 'sameAs'] },
  LocalBusiness: { required: ['name', 'address'], recommended: ['telephone', 'url', 'openingHoursSpecification', 'geo'] },
  WebSite: { required: ['name', 'url'] },
  BreadcrumbList: { required: ['itemListElement'] },
  FAQPage: { required: ['mainEntity'] },
  Event: { required: ['name', 'startDate', 'location'], recommended: ['description', 'image', 'endDate', 'offers', 'eventStatus'] },
  JobPosting: { required: ['title', 'description', 'datePosted', 'hiringOrganization'], recommended: ['jobLocation', 'validThrough', 'employmentType', 'baseSalary'] },
  Recipe: { required: ['name', 'image'], recommended: ['recipeIngredient', 'recipeInstructions', 'author', 'totalTime'] },
  VideoObject: { required: ['name', 'thumbnailUrl', 'uploadDate'], recommended: ['description', 'contentUrl', 'embedUrl', 'duration'] },
  Course: { required: ['name', 'description'], recommended: ['provider'] },
  Person: { required: ['name'] },
  Review: { required: ['itemReviewed', 'author', 'reviewRating'] },
  AggregateRating: { required: ['ratingValue'], anyOf: [['ratingCount', 'reviewCount']] },
  SoftwareApplication: { required: ['name'], anyOf: [['offers', 'aggregateRating', 'review']], recommended: ['applicationCategory', 'operatingSystem'] },
  Service: { required: ['name'], recommended: ['provider', 'serviceType', 'areaServed', 'description'] },
  ProfilePage: { required: ['mainEntity'] },
  ItemList: { required: ['itemListElement'] },
};

function hasProp(entity, prop) {
  const v = entity[prop];
  if (v == null || v === '') return false;
  if (Array.isArray(v)) return v.length > 0;
  return true;
}

export function validateEntity(entity) {
  const issues = [];
  const types = [].concat(entity['@type'] || []).map(normalizeType);
  for (const t of types) {
    const rule = RULES[ruleKey(t)];
    if (!rule) continue;
    for (const p of rule.required || []) {
      if (!hasProp(entity, p)) issues.push({ severity: 'error', type: t, message: `${t} is missing required "${p}"` });
    }
    for (const group of rule.anyOf || []) {
      if (!group.some((p) => hasProp(entity, p))) issues.push({ severity: rule.anyOfNote ? 'warning' : 'error', type: t, message: `${t} needs one of: ${group.join(', ')}${rule.anyOfNote ? ' ' + rule.anyOfNote : ''}` });
    }
    for (const p of rule.recommended || []) {
      if (!hasProp(entity, p)) issues.push({ severity: 'warning', type: t, message: `${t} is missing recommended "${p}"` });
    }
  }
  return issues;
}

// ---------------------------------------------------------------------------
// Page-type playbook. `required` drives the missing/partial/complete status;
// `recommended` is shown as "nice to have".
// ---------------------------------------------------------------------------
export const PAGE_TYPES = {
  home: {
    label: 'Homepage',
    required: ['Organization', 'WebSite'],
    recommended: [],
    why: 'Defines the brand entity (name, logo, social profiles) and the site name Google shows in results. Google recommends putting Organization markup on the homepage or one "about" page.',
  },
  about: {
    label: 'About page',
    required: ['AboutPage', 'Organization'],
    recommended: ['BreadcrumbList'],
    why: 'AboutPage tells search engines this page describes the company. Organization here should carry the fullest details: founders, founding date, address, sameAs.',
  },
  contact: {
    label: 'Contact page',
    required: ['ContactPage', 'Organization'],
    recommended: ['BreadcrumbList'],
    why: 'ContactPage plus an Organization with contactPoint (phone, email, contactType) and address.',
  },
  blog_post: {
    label: 'Blog post / Article',
    required: ['BlogPosting', 'BreadcrumbList'],
    recommended: ['Person'],
    why: 'BlogPosting (or Article/NewsArticle) gives Google the headline, images, publish/modified dates and author. A Person author with a URL supports E-E-A-T signals.',
  },
  listing: {
    label: 'Blog / Archive listing',
    required: ['CollectionPage', 'BreadcrumbList'],
    recommended: ['ItemList'],
    why: 'Index, category, tag and hub pages are collections. CollectionPage plus an ItemList of the linked items describes the structure.',
  },
  product: {
    label: 'Product page',
    required: ['Product', 'BreadcrumbList'],
    recommended: [],
    why: 'Product with Offer (price, currency, availability) qualifies for product snippets and merchant listings. Add aggregateRating/review, brand, sku/gtin, shipping and return policy.',
  },
  product_category: {
    label: 'Product category',
    required: ['CollectionPage', 'BreadcrumbList'],
    recommended: ['ItemList'],
    why: 'Category and collection pages should not use Product markup. Use CollectionPage + ItemList of the product URLs, plus breadcrumbs.',
  },
  service: {
    label: 'Service page',
    required: ['Service', 'BreadcrumbList'],
    recommended: [],
    why: 'Service with provider (your Organization), serviceType and areaServed describes what you offer. There is no rich result, but it strengthens entity understanding for search and AI answers.',
  },
  faq: {
    label: 'FAQ page',
    required: ['FAQPage', 'BreadcrumbList'],
    recommended: [],
    why: 'FAQPage with Question/Answer pairs. Since Aug 2023 Google only shows FAQ rich results for well-known government and health sites, but the markup is still valid and used by other engines and AI answers.',
  },
  profile: {
    label: 'Team / Author profile',
    required: ['ProfilePage', 'Person'],
    recommended: ['BreadcrumbList'],
    why: 'ProfilePage with a Person mainEntity (name, jobTitle, image, sameAs, worksFor). It supports author authority for the posts that person wrote.',
  },
  event: {
    label: 'Event page',
    required: ['Event', 'BreadcrumbList'],
    recommended: [],
    why: 'Event (name, startDate, location, offers, eventStatus, attendance mode) qualifies for event experiences in Google Search.',
  },
  job: {
    label: 'Job posting',
    required: ['JobPosting'],
    recommended: ['BreadcrumbList'],
    why: 'JobPosting is required for Google for Jobs (title, description, datePosted, hiringOrganization, jobLocation, validThrough, baseSalary).',
  },
  location: {
    label: 'Location / Store page',
    required: ['LocalBusiness', 'BreadcrumbList'],
    recommended: [],
    why: 'LocalBusiness, or a more specific subtype such as Dentist or Restaurant, with address, geo, telephone and openingHours, for each physical location.',
  },
  recipe: {
    label: 'Recipe',
    required: ['Recipe', 'BreadcrumbList'],
    recommended: [],
    why: 'Recipe (image, ingredients, instructions, times, nutrition, rating) qualifies for recipe rich results.',
  },
  video: {
    label: 'Video page',
    required: ['VideoObject', 'BreadcrumbList'],
    recommended: [],
    why: 'VideoObject (name, thumbnailUrl, uploadDate, contentUrl/embedUrl, duration) makes the video eligible for video features.',
  },
  course: {
    label: 'Course page',
    required: ['Course', 'BreadcrumbList'],
    recommended: [],
    why: 'Course with name, description and provider. Google has scaled back course rich results, but the markup is still valid schema.org and useful for entity understanding.',
  },
  pricing: {
    label: 'Pricing page',
    required: ['WebPage', 'BreadcrumbList'],
    recommended: ['Product'],
    why: 'For SaaS or plan pricing, mark up each plan as Product/SoftwareApplication with Offers. Otherwise use plain WebPage.',
  },
  case_study: {
    label: 'Case study / Portfolio',
    required: ['Article', 'BreadcrumbList'],
    recommended: [],
    why: 'Case studies read as long-form articles. Use Article with author/publisher, plus breadcrumbs.',
  },
  legal: {
    label: 'Legal / Policy page',
    required: ['WebPage'],
    recommended: [],
    why: 'Privacy, terms and policy pages only need basic WebPage markup. They are low priority.',
  },
  page: {
    label: 'General page',
    required: ['WebPage', 'BreadcrumbList'],
    recommended: [],
    why: 'Baseline WebPage markup connected to your WebSite and Organization, plus breadcrumbs.',
  },
};

/** Required/recommended schema for a page, adding content-driven extras. */
export function recommendFor(pageType, page) {
  const base = PAGE_TYPES[pageType] || PAGE_TYPES.page;
  const required = [...base.required];
  const recommended = [...base.recommended];
  const add = (t) => { if (!required.includes(t) && !recommended.includes(t)) recommended.push(t); };
  if (page) {
    if (page.faqs?.length >= 2 && pageType !== 'faq') add('FAQPage');
    if (page.videos?.length && pageType !== 'video') add('VideoObject');
    if (pageType === 'home' && (page.address || page.phones?.length) && page.localSignals) add('LocalBusiness');
    if (page.hasBreadcrumbUi && pageType !== 'home') add('BreadcrumbList');
    if (page.rating && ['product', 'service', 'course', 'recipe'].includes(pageType)) add('AggregateRating');
  }
  return { required, recommended };
}

// Short notes shown in the "schema playbook" panel.
export const SCHEMA_NOTES = {
  Organization: 'Brand entity: name, url, logo, sameAs (social profiles), contactPoint. Put it on the homepage and about page, and reference it by @id everywhere else.',
  WebSite: 'Site name in Google results. Homepage only.',
  BreadcrumbList: 'Breadcrumb trail in results. Use it on every page except the homepage.',
  BlogPosting: 'Subtype of Article for blog content. Article and NewsArticle also satisfy this requirement.',
  Article: 'Headline, image, dates and author for editorial content.',
  Product: 'Product snippets and merchant listings. Needs offers, review or aggregateRating.',
  Service: 'Describes a service you provide. Link it to your Organization as provider.',
  FAQPage: 'Question/answer pairs. Rich results are limited to government and health sites since 2023.',
  CollectionPage: 'A page listing other items (category, archive, hub).',
  ItemList: 'Ordered list of URLs on a listing page.',
  AboutPage: 'WebPage subtype for an about page.',
  ContactPage: 'WebPage subtype for a contact page.',
  ProfilePage: 'WebPage subtype whose mainEntity is a Person or Organization.',
  Person: 'An author or team member: name, jobTitle, image, sameAs.',
  Event: 'Event experience in Google Search.',
  JobPosting: 'Google for Jobs listing.',
  LocalBusiness: 'Physical location: address, geo, hours, phone.',
  Recipe: 'Recipe rich results.',
  VideoObject: 'Video features in Search.',
  Course: 'Educational course.',
  WebPage: 'Baseline page entity tying the page to WebSite and Organization.',
  AggregateRating: 'Star ratings. Must reflect genuine reviews shown on the page.',
};
