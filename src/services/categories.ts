import { ALL_SOURCE_IDS, getSourceById, type SourceId } from './sources';

export type ComicType = 'manga' | 'manhwa' | 'manhua';

export interface Category {
  id: string;
  label: string;
  /**
   * Each site's own genre value. Sites tag inconsistently and combine several values with
   * AND, so this holds the one name per site that matches the most series.
   */
  genres: Partial<Record<SourceId, string>>;
}

export const COMIC_TYPES: { id: ComicType; label: string }[] = [
  { id: 'manga', label: 'มังงะญี่ปุ่น' },
  { id: 'manhwa', label: 'มังฮวาเกาหลี' },
  { id: 'manhua', label: 'มันฮวาจีน' },
];

function category(
  id: string,
  label: string,
  gomanga: string | null,
  darkmanga: string | null,
  upmanga: string | null,
  singmanga: string | null,
  slowmanga: string | null,
  sodsai: string | null,
  manga168: string | null,
  blackcat: string | null,
  bullymanga: string | null,
  nanomanga: string | null
): Category {
  const all = {
    gomanga,
    darkmanga,
    upmanga,
    singmanga,
    slowmanga,
    sodsai,
    manga168,
    blackcat,
    bullymanga,
    nanomanga,
  };
  const genres = Object.fromEntries(Object.entries(all).filter(([, value]) => value !== null));
  return { id, label, genres: genres as Category['genres'] };
}

export const CATEGORIES: Category[] = [
  category('action', 'แอ็กชัน', '2', '2', '2', 'action', '137', '5', 'action', 'action', 'Action', 'action'),
  category('adventure', 'ผจญภัย', '3', '19', '25', 'adventure', '138', '2', 'adventure', 'adventure', 'Adventure', 'adventure'),
  category('fantasy', 'แฟนตาซี', '4', '4', '26', 'fantasy', '139', '6', 'fantasy', 'fantasy', 'Fantasy', 'fantasy'),
  category('isekai', 'ต่างโลก', '38', '92', '53', 'isekai', '5', '3405', 'isekai', 'isekai', 'Isekai', 'isekai'),
  category('reincarnation', 'เกิดใหม่', '39', '11', '56', 'reincarnation', null, '9371', 'reincarnation', null, 'Reborn', 'พระเอกเกิดใหม่'),
  category('system', 'ระบบ', '7', null, '64', null, '60', null, null, null, 'System', 'ระบบ'),
  category('martial-arts', 'ศิลปะการต่อสู้', '17', '16', '5', 'martial-arts', '157', '50', 'martial-arts', 'martial-arts', 'Murim', 'martial-arts'),
  category('comedy', 'ตลก', '12', '15', '3', 'comedy', '205', '8', 'comedy', 'comedy', 'Funny', 'comedy'),
  category('romance', 'โรแมนติก', '47', '49', '21', 'romance', '234', '20', 'romance', 'romance', 'Romance', 'romance'),
  category('drama', 'ดราม่า', '13', '3', '4', 'drama', '148', '12', 'drama', 'drama', 'Drama', 'drama'),
  category('school', 'ชีวิตในโรงเรียน', '29', '24', '13', 'school-life', '150', '18', 'school-life', 'school-life', null, 'school-life'),
  category('slice-of-life', 'ชีวิตประจำวัน', '67', '82', '9', 'slice-of-life', '1041', '28', 'slice-of-life', 'slice-of-life', 'life-style', 'slice-of-life'),
  category('harem', 'ฮาเร็ม', '23', '61', '27', 'harem', '231', '21', 'harem', 'harem', 'Harem', 'harem'),
  category('supernatural', 'เหนือธรรมชาติ', '33', '37', '22', 'supernatural', '161', '11', 'supernatural', 'supernatural', 'Supernatural', 'supernatural'),
  category('horror', 'สยองขวัญ', '31', '34', '66', 'horror', '296', '60', 'horror', 'horror', 'Horror', 'horror'),
  category('mystery', 'ลึกลับสืบสวน', '32', '56', '267', 'mystery', '225', '25', 'mystery', 'mystery', 'Mysterious', 'mystery'),
  category('psychological', 'จิตวิทยา', '55', '36', '18', 'psychological', '149', '14', 'psychological', 'psychological', 'Psychological', 'psychological'),
  category('sci-fi', 'ไซไฟ', '19', '20', '97', 'sci-fi', '226', '7', 'sci-fi', 'sci-fi', 'Sci-fi', 'sci-fi'),
  category('historical', 'ย้อนยุค', '16', '62', '79', 'historical', '156', '54', 'historical', null, 'Retro', 'ย้อนยุค'),
  category('sports', 'กีฬา', '70', '152', '7', 'sports', '1185', '31', 'sports', 'sports', null, 'กีฬา'),
  category('tragedy', 'โศกนาฏกรรม', '56', '38', '19', 'tragedy', '1026', '15', 'tragedy', null, 'Tragedy', null),
  category('shounen', 'โชเน็น', '5', '5', '6', 'shounen', '140', '4', 'shounen', 'shounen', 'Shounen', 'shounen'),
  category('seinen', 'เซเน็น', '35', '25', '14', 'seinen', '151', '33', 'seinen', null, null, 'seinen'),
  category('shoujo', 'โชโจ', '66', '50', '47', 'shoujo', '446', '62', 'shoujo', null, 'Shoujo', 'shoujo'),
  category('josei', 'โจเซ', '64', '314', '198', 'josei', '451', '89', 'josei', null, 'Josei', 'josei'),
];

export function getCategoryById(id?: string): Category | undefined {
  return CATEGORIES.find((c) => c.id === id);
}

export function sourcesForCategory(
  cat: Category | undefined,
  visible: readonly SourceId[] = ALL_SOURCE_IDS
): SourceId[] {
  return visible.filter((id) => !cat || cat.genres[id] !== undefined);
}

export interface CatalogQuery {
  category?: Category;
  type?: ComicType;
  page: number;
}

const BULLY_TYPE_SLUG: Record<ComicType, string> = {
  manga: 'Manga',
  manhwa: 'Manhwa',
  manhua: 'Manhua',
};

const NANO_TYPE_SLUG: Record<ComicType, string> = {
  manga: 'มังงะญี่ปุ่น',
  manhwa: 'manhwa',
  manhua: 'manhua',
};

/** Null when the site does not have the category. */
export function buildCatalogUrl(sourceId: SourceId, query: CatalogQuery): string | null {
  const genre = query.category?.genres[sourceId];
  if (query.category && genre === undefined) return null;
  const { baseUrl } = getSourceById(sourceId);

  if (sourceId === 'manga168') {
    const params = ['view=titles', 'sort=latest', `page=${query.page}`];
    if (query.type) params.push(`type=${query.type}`);
    if (genre) params.push(`genre=${encodeURIComponent(genre)}`);
    return `${baseUrl}/api/manga/catalog?${params.join('&')}`;
  }

  if (sourceId === 'blackcat') {
    if (genre && query.type) return null;
    const suffix = query.page > 1 ? `?page=${query.page}` : '';
    if (genre) return `${baseUrl}/genre/${encodeURIComponent(genre)}${suffix}`;
    if (query.type) return `${baseUrl}/genre/${query.type}${suffix}`;
    return `${baseUrl}/manga${suffix}`;
  }

  if (sourceId === 'bullymanga') {
    const pageSuffix = query.page > 1 ? `/${query.page}` : '';
    if (genre) return `${baseUrl}/genres/${encodeURIComponent(genre)}${pageSuffix}`;
    if (query.type) return `${baseUrl}/genres/${BULLY_TYPE_SLUG[query.type]}${pageSuffix}`;
    return `${baseUrl}/genres/all${pageSuffix}`;
  }

  if (sourceId === 'nanomanga') {
    const pagePath = query.page > 1 ? `page/${query.page}/` : '';
    if (genre && query.type) {
      return `${baseUrl}/${pagePath}?s=&post_type=wp-manga&genre%5B%5D=${encodeURIComponent(genre)}&genre%5B%5D=${encodeURIComponent(NANO_TYPE_SLUG[query.type])}&op=1&m_orderby=latest`;
    }
    if (genre) {
      return `${baseUrl}/manga-genre/${encodeURIComponent(genre)}/${pagePath}?m_orderby=latest`;
    }
    if (query.type) {
      return `${baseUrl}/manga-genre/${encodeURIComponent(NANO_TYPE_SLUG[query.type])}/${pagePath}?m_orderby=latest`;
    }
    return `${baseUrl}/manga/${pagePath}?m_orderby=latest`;
  }

  const params: string[] = [];
  if (genre) params.push(`${encodeURIComponent('genre[]')}=${encodeURIComponent(genre)}`);
  if (query.type) params.push(`type=${query.type}`);
  params.push('order=update');
  if (query.page > 1) params.push(`page=${query.page}`);
  return `${baseUrl}/manga/?${params.join('&')}`;
}
