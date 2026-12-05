import type { PersonSlug } from "./constants";

/**
 * 인물 페이지(/people/[slug])에 쓰는 소개. Notion 기획 문서 2.3·8.5·8.8에 확인된 사실만 적는다.
 * 추측이나 평가는 넣지 않는다. 채널은 운영 DB의 channels 와 같은 channelId 기준이다.
 */
export type PersonProfile = {
  slug: PersonSlug;
  name: string;
  /** 한두 문장. 검색 결과 설명문으로도 쓴다. */
  intro: string;
  /** 다른 이름으로 영상에 나오는 경우. 분류 규칙의 person_names 별칭과 같다. */
  aliases?: string[];
  channels: { title: string; channelId: string; note: string }[];
};

export const PERSON_PROFILES: Record<PersonSlug, PersonProfile> = {
  yongju: {
    slug: "yongju",
    name: "이용주",
    intro:
      "메타코미디(피식대학) 코미디언. 유튜브 채널 '용쥬르이용주' 제작 총괄. '퍼스트 펭귄'이라는 팬덤 구호가 이 채널에서 나왔다.",
    channels: [
      { title: "용쥬르이용주", channelId: "UCEdixbN7er9w3--3v3ResOQ", note: "본인 채널" },
      { title: "피식대학", channelId: "UCGX5sP4ehBkihHwt5bs5wvg", note: "출연" },
    ],
  },
  seonmin: {
    slug: "seonmin",
    name: "이선민",
    intro: "메타코미디(피식대학) 코미디언. 대표 콘텐츠 「선민이네 집 급습」의 주인공.",
    aliases: ["이대길", "황득근", "따릉맨"],
    channels: [
      { title: "퍼스트펭귄 이선민", channelId: "UCDItsw2i7cSkRkU59afcLuA", note: "본인 채널" },
      { title: "면상들", channelId: "UCEUL40nXJFCBv9z3Q1V6YMQ", note: "공동 운영" },
      { title: "더면상", channelId: "UCL78V7SKGFWqIaNinBcn7-A", note: "공동 운영" },
      { title: "스튜디오ㅋㅇㅋ", channelId: "UCpTlj6pukpEPvPnC1PGo9uw", note: "고정 출연" },
    ],
  },
  yeongwoo: {
    slug: "yeongwoo",
    name: "유영우",
    intro: "메타코미디(피식대학) 코미디언. 급습·브이로그 영상에 고정으로 함께 나온다.",
    channels: [
      { title: "유스데스크 YOO'S DESK.", channelId: "UCQmGQPqJyCE722ML7GoOL8Q", note: "본인 채널" },
      { title: "스튜디오ㅋㅇㅋ", channelId: "UCpTlj6pukpEPvPnC1PGo9uw", note: "고정 출연" },
      { title: "STUDIO OMG", channelId: "UCvkhohvvUoZcsdOU5gWI5-A", note: "「안녕들하십니까」 고정 출연" },
    ],
  },
};

export const channelUrl = (channelId: string) => `https://www.youtube.com/channel/${channelId}`;
