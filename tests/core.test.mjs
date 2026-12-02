import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanSocialUrl, extractUrlsFromMultiline } from '../src/utils/urlCleaner.js';
import {
  classifyIntent,
  deduplicateUsers,
  exportCommentsToCsv,
  parseRawWebTextToComments,
} from '../src/utils/commentParser.js';

test('cleanSocialUrl strips tracking params and detects all 4 platforms', () => {
  const ig = cleanSocialUrl('https://www.instagram.com/p/C8abc123/?igsh=MzRlODBiNWFlZA==&utm_source=ig_web');
  assert.equal(ig.valid, true);
  assert.equal(ig.platform, 'instagram');
  assert.equal(ig.cleanedUrl, 'https://www.instagram.com/p/C8abc123');
  assert.deepEqual(ig.strippedParams.sort(), ['igsh', 'utm_source']);

  const ytShort = cleanSocialUrl('https://youtu.be/dQw4w9WgXcQ?si=track123&dlrf=1&srtk=2');
  assert.equal(ytShort.valid, true);
  assert.equal(ytShort.platform, 'youtube');
  assert.equal(ytShort.videoId, 'dQw4w9WgXcQ');
  assert.equal(ytShort.cleanedUrl, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');

  const fb = cleanSocialUrl(
    'https://www.facebook.com/permalink.php?story_fbid=111222&id=333444&fbclid=IwAR999&__tn__=R'
  );
  assert.equal(fb.valid, true);
  assert.equal(fb.platform, 'facebook');
  assert.equal(fb.cleanedUrl, 'https://www.facebook.com/permalink.php?story_fbid=111222&id=333444');

  const tt = cleanSocialUrl(
    'https://www.tiktok.com/@shop/video/7345678901234567890?is_from_webapp=1&sender_device=pc'
  );
  assert.equal(tt.valid, true);
  assert.equal(tt.platform, 'tiktok');
  assert.equal(tt.cleanedUrl, 'https://www.tiktok.com/@shop/video/7345678901234567890');
});

test('extractUrlsFromMultiline deduplicates and extracts valid links', () => {
  const urls = extractUrlsFromMultiline(`
    https://www.youtube.com/watch?v=dQw4w9WgXcQ
    https://www.youtube.com/watch?v=dQw4w9WgXcQ
    ลิงก์โพสต์: https://www.instagram.com/p/abc/
  `);
  assert.equal(urls.length, 2);
  assert.equal(urls[1], 'https://www.instagram.com/p/abc/');
});

test('parseRawWebTextToComments crops head/tail, strips UI noise, and handles FB & YT formats', () => {
  const raw = `
Header junk before reactions
Log in or sign up
All reactions:
1.2K
125 การแชร์
240 shares
@Join
@3 of 4
@Password
[![Image 1](https://cdn.example.com/a.jpg)](https://facebook.com/photo)
[Natcha Beauty](https://www.facebook.com/natcha.beauty)
แฟนตัวยง
สนใจเซ็ตนี้ค่ะ ราคาเท่าไหร่คะ?
ถูกใจ
ตอบกลับ
5 นาทีที่แล้ว

@somchai_review
2h
ตัวนี้ใช้ดีมากครับ @plai_fah ลองดูเลย
Reply

[Kittipong Shop](https://www.facebook.com/kittipong.shop)
Top fan
ดีมากเลยครับ
1 ชม.
ถูกใจ

Shared by Demo Page
See more on Facebook
Footer copyright
`;

  const parsed = parseRawWebTextToComments(raw, {
    platform: 'facebook',
    sourceUrl: 'https://www.facebook.com/demo/posts/1',
    postTitle: 'Demo Post',
  });

  assert.equal(parsed.length, 3);

  assert.equal(parsed[0].author, 'Natcha Beauty');
  assert.equal(parsed[0].text, 'สนใจเซ็ตนี้ค่ะ ราคาเท่าไหร่คะ?');
  assert.equal(parsed[0].intent, 'สนใจ/สอบถาม');

  assert.equal(parsed[1].author, '@somchai_review');
  assert.equal(parsed[1].text, 'ตัวนี้ใช้ดีมากครับ @plai_fah ลองดูเลย');
  assert.equal(parsed[1].intent, 'แท็กเพื่อน');
  assert.equal(parsed[1].publishedAt, '2h');

  assert.equal(parsed[2].author, 'Kittipong Shop');
  assert.equal(parsed[2].text, 'ดีมากเลยครับ');
  assert.equal(parsed[2].intent, 'ทั่วไป');
});

test('deduplicateUsers collapses repeated authors and exportCommentsToCsv adds UTF-8 BOM', () => {
  const list = [
    { author: '@Alice', text: 'สนใจค่ะ', intent: 'สนใจ/สอบถาม', platform: 'tiktok' },
    { author: 'alice', text: 'CF 1 ชิ้น', intent: 'สนใจ/สอบถาม', platform: 'instagram' },
    { author: 'Bob', text: 'สวยมาก', intent: 'ทั่วไป', platform: 'facebook' },
  ];

  const deduped = deduplicateUsers(list);
  assert.equal(deduped.length, 2);
  assert.equal(deduped[0].duplicateCount, 2);
  assert.equal(deduped[1].duplicateCount, 1);

  assert.equal(classifyIntent('CF 2 กล่อง'), 'สนใจ/สอบถาม');
  assert.equal(classifyIntent('ป้ายยา @friend_1'), 'แท็กเพื่อน');
  assert.equal(classifyIntent('สวยมากเลยค่ะ'), 'ทั่วไป');

  const csv = exportCommentsToCsv(deduped);
  assert.equal(csv.startsWith('\uFEFF'), true);
  assert.equal(csv.includes('แพลตฟอร์ม,ชื่อผู้คอมเมนต์'), true);
});


import {
  extractBalancedJson,
  extractYouTubeCommentsFromInnertubePayload,
  findYouTubeCommentToken,
} from '../src/server/commentFetcher.js';

test('isFullWebPage prevents YouTube video description from being parsed as a comment', () => {
  const youtubeJinaOutput = `
Title: รีวิวเซรั่มตัวดัง 2026 - YouTube
URL Source: https://www.youtube.com/watch?v=abc12345678
Markdown Content:
[Beauty Channel](https://www.youtube.com/@BeautyChannel)
125K subscribers
Subscribe
1.2M views 2 days ago
รายละเอียดสินค้าในคลิปนี้: เซรั่มบำรุงผิวสูตรเข้มข้น สนใจสั่งซื้อได้ที่ลิงก์ด้านล่างเลยค่ะ
...more
Related videos
`;

  const parsed = parseRawWebTextToComments(youtubeJinaOutput, {
    isFullWebPage: true,
    platform: 'youtube',
    sourceUrl: 'https://www.youtube.com/watch?v=abc12345678',
    postTitle: 'รีวิวเซรั่มตัวดัง 2026',
  });
  assert.equal(parsed.length, 0);
});

test('isFullWebPage prevents Facebook login-wall post description from leaking as a comment', () => {
  const fbLoginWallOutput = `
Title: My Shop Page - โปรโมชั่น 1 แถม 1 | Facebook
URL Source: https://www.facebook.com/myshop/posts/12345
Markdown Content:
[My Shop Page](https://www.facebook.com/myshop)
โปรโมชั่น 1 แถม 1 วันนี้วันเดียว สนใจทักแชทได้เลยค่ะ ราคา 299 บาท
All reactions:
See more on Facebook
Log in or sign up for Facebook
`;

  const parsed = parseRawWebTextToComments(fbLoginWallOutput, {
    isFullWebPage: true,
    platform: 'facebook',
    sourceUrl: 'https://www.facebook.com/myshop/posts/12345',
    postTitle: 'My Shop Page - โปรโมชั่น 1 แถม 1',
  });
  assert.equal(parsed.length, 0);
});

test('isFullWebPage excludes post description above All reactions and returns only real comments below', () => {
  const fbPublicComments = `
Title: Demo Shop | Facebook
Markdown Content:
[Demo Shop](https://www.facebook.com/demoshop)
คำอธิบายโพสต์: กางเกงยีนส์รุ่นใหม่ ราคา 490 บาท สนใจทักเลย
All reactions:
[Customer One](https://www.facebook.com/customer.one)
สนใจสีดำไซส์ M ค่ะ
ถูกใจ
ตอบกลับ
5 นาทีที่แล้ว
Shared by Demo Shop
`;

  const parsed = parseRawWebTextToComments(fbPublicComments, {
    isFullWebPage: true,
    platform: 'facebook',
    sourceUrl: 'https://www.facebook.com/demoshop/posts/99',
  });
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].author, 'Customer One');
  assert.equal(parsed[0].text, 'สนใจสีดำไซส์ M ค่ะ');
});

test('Mode 2 Ctrl+A paste strips video description before 128 Comments / Sort by marker', () => {
  const ctrlAPaste = `
[Tech Reviewer](https://www.youtube.com/@TechReviewer)
500K subscribers
คำอธิบายวิดีโอ: สเปคเครื่องรุ่นใหม่พร้อมลิงก์สั่งซื้อใน description
128 Comments
Sort by

@buyer_th
1h
ราคาเท่าไหร่ครับ มีผ่อนไหม?
Reply

@fan_club
30m
รีวิวละเอียดมากครับ
Reply
`;

  const parsed = parseRawWebTextToComments(ctrlAPaste, {
    isFullWebPage: false,
    platform: 'youtube',
    sourceUrl: 'https://www.youtube.com/watch?v=xyz12345678',
  });
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].author, '@buyer_th');
  assert.equal(parsed[0].text, 'ราคาเท่าไหร่ครับ มีผ่อนไหม?');
  assert.equal(parsed[1].author, '@fan_club');
});

test('findYouTubeCommentToken and extractYouTubeCommentsFromInnertubePayload target comments only', () => {
  const html = `
    <script>var ytInitialData = {"contents":{"twoColumnWatchNextResults":{"secondaryResults":{"continuationCommand":{"token":"RELATED_VIDEOS_TOKEN"}},"results":{"results":{"contents":[{"itemSectionRenderer":{"sectionIdentifier":"comment-item-section","contents":[{"continuationItemRenderer":{"continuationEndpoint":{"continuationCommand":{"token":"COMMENTS_TOKEN_123"}}}}]}}]}}}}};</script>
  `;
  const ytData = extractBalancedJson(html, 'var ytInitialData =');
  const tokenInfo = findYouTubeCommentToken(ytData);
  assert.equal(tokenInfo.commentsDisabled, false);
  assert.equal(tokenInfo.token, 'COMMENTS_TOKEN_123');

  const innertubePayload = {
    frameworkUpdates: {
      entityBatchUpdate: {
        mutations: [
          {
            payload: {
              commentEntityPayload: {
                author: { displayName: '@nina_th' },
                properties: {
                  commentId: 'Ugx123',
                  content: { content: 'สนใจสินค้าค่ะ ราคาเท่าไหร่คะ?' },
                  publishedTime: '2 ชั่วโมงที่ผ่านมา',
                },
              },
            },
          },
        ],
      },
    },
    onResponseReceivedEndpoints: [
      {
        appendContinuationItemsAction: {
          continuationItems: [
            { continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: 'NEXT_PAGE_456' } } } },
          ],
        },
      },
    ],
  };

  const extracted = extractYouTubeCommentsFromInnertubePayload(innertubePayload);
  assert.equal(extracted.comments.length, 1);
  assert.equal(extracted.comments[0].author, '@nina_th');
  assert.equal(extracted.comments[0].text, 'สนใจสินค้าค่ะ ราคาเท่าไหร่คะ?');
  assert.equal(extracted.nextToken, 'NEXT_PAGE_456');
});
