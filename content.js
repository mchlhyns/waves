// Parker content script — extracts image + artist + sourceUrl from the current page.

const extractors = {
  pixiv: {
    matches: /pixiv\.net/,
    extract() {
      const data = { imageUrl: null, artist: null, avatarUrl: null, sourceUrl: window.location.href, sourceType: 'pixiv' };

      // Artist name + avatar
      const artistProfileImg = document.querySelector('main section div[role="img"][title]');
      if (artistProfileImg?.title) {
        data.artist = artistProfileImg.title;
        const avatarImg = artistProfileImg.querySelector('img[src*="i.pximg.net"]');
        if (avatarImg?.src) data.avatarUrl = avatarImg.src.replace('https://i.pximg.net', 'https://i.pixiv.cat');
      }

      if (!data.artist) {
        const allUserLinks = document.querySelectorAll('main a[href*="/users/"][data-gtm-value]');
        for (const link of allUserLinks) {
          const inComments = link.closest('.CommentList_wrapper__iJjW6') || link.closest('[class*="Comment"]');
          if (inComments) continue;
          const imgWithTitle = link.querySelector('div[title]');
          if (imgWithTitle?.title) {
            data.artist = imgWithTitle.title;
            const avatarImg = link.querySelector('img[src*="i.pximg.net"]');
            if (avatarImg?.src) data.avatarUrl = avatarImg.src.replace('https://i.pximg.net', 'https://i.pixiv.cat');
            break;
          }
          const divText = link.querySelector('div');
          if (divText?.textContent.trim() && !divText.textContent.includes('Follow') && !divText.textContent.includes('View all')) {
            data.artist = divText.textContent.trim(); break;
          }
        }
      }

      if (!data.artist) {
        const meta = document.querySelector('meta[property="twitter:creator"]') || document.querySelector('meta[name="author"]');
        if (meta) data.artist = meta.content;
      }

      // Image URL
      const img = document.querySelector('figure img[src*="i.pximg.net"]');
      if (img?.src) data.imageUrl = img.src.replace(/\/c\/\d+x\d+[^\/]*\//, '/');

      if (!data.imageUrl) {
        const originalLink = document.querySelector('figure a[href*="img-original"]');
        if (originalLink) {
          data.imageUrl = originalLink.href
            .replace('img-original', 'img-master')
            .replace(/\.(jpg|png)$/, '_master1200.$1');
        }
      }

      if (!data.imageUrl) {
        const og = document.querySelector('meta[property="og:image"]');
        if (og) data.imageUrl = og.content;
      }

      return data;
    }
  },

  artstation: {
    matches: /artstation\.com/,
    async extract() {
      const data = { imageUrl: null, artist: null, avatarUrl: null, sourceUrl: window.location.href, sourceType: 'artstation' };

      // Use the ArtStation API for artist + avatar — DOM selectors are unreliable on their SPA
      const m = window.location.href.match(/artstation\.com\/artwork\/([^/?#]+)/);
      if (m) {
        try {
          const res = await fetch(`https://www.artstation.com/projects/${m[1]}.json`);
          if (res.ok) {
            const json = await res.json();
            const user = json.user || {};
            if (user.full_name || user.username) data.artist = user.full_name || user.username;
            if (user.medium_avatar_url) data.avatarUrl = user.medium_avatar_url;
          }
        } catch {}
      }

      if (!data.artist) {
        const authorEl = document.querySelector('.project-author-name a');
        if (authorEl?.textContent.trim()) data.artist = authorEl.textContent.trim();
      }

      if (!data.artist) {
        try {
          const jsonLd = document.querySelector('script[type="application/ld+json"]');
          if (jsonLd) {
            const parsed = JSON.parse(jsonLd.textContent);
            if (parsed.author?.name) data.artist = parsed.author.name;
            if (parsed.image) data.imageUrl = Array.isArray(parsed.image) ? parsed.image[0] : parsed.image;
          }
        } catch {}
      }

      if (!data.artist) {
        const meta = document.querySelector('meta[name="author"]');
        if (meta) data.artist = meta.content;
      }

      if (!data.imageUrl) {
        const src = document.querySelector('picture source[media*="1200px"]');
        if (src?.srcset) {
          data.imageUrl = src.srcset.split(' ')[0]
            .replace(/\/large\//, '/4k/')
            .replace(/\/medium\//, '/4k/')
            .replace(/\/small\//, '/4k/');
        }
      }

      if (!data.imageUrl) {
        const mainImg = document.querySelector('img.img-fluid[src*="cdnb.artstation.com"]') ||
                        document.querySelector('img.img-fluid[src*="cdna.artstation.com"]') ||
                        document.querySelector('img[src*="cdnb.artstation.com"]') ||
                        document.querySelector('img[src*="cdna.artstation.com"]');
        if (mainImg?.src) {
          data.imageUrl = mainImg.src.replace(/\/large\//, '/4k/').replace(/\/medium\//, '/4k/').replace(/\/small\//, '/4k/');
        }
      }

      if (!data.imageUrl) {
        const og = document.querySelector('meta[property="og:image"]');
        if (og?.content) data.imageUrl = og.content;
      }

      return data;
    }
  },

  bluesky: {
    matches: /bsky\.app/,
    async extract() {
      const data = { imageUrl: null, artist: null, avatarUrl: null, sourceUrl: window.location.href, sourceType: 'bluesky' };

      try {
        const jsonLd = document.querySelector('script[type="application/ld+json"]');
        if (jsonLd) {
          const parsed = JSON.parse(jsonLd.textContent);
          if (parsed.author?.name) data.artist = parsed.author.name;
        }
      } catch {}

      const urlMatch = window.location.pathname.match(/\/profile\/([^\/]+)/);
      if (urlMatch) {
        if (!data.artist) data.artist = urlMatch[1];
        try {
          const res = await fetch(`https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(urlMatch[1])}`);
          if (res.ok) {
            const profile = await res.json();
            if (profile.displayName) data.artist = profile.displayName;
            if (profile.avatar) data.avatarUrl = profile.avatar;
          }
        } catch {}
      }

      const postImages = document.querySelectorAll('img[src*="cdn.bsky.app"]');
      for (const img of postImages) {
        const isAvatar = img.closest('figure') ||
          img.alt?.toLowerCase().includes('avatar') ||
          img.src.includes('/avatar/') ||
          img.closest('[aria-label*="avatar" i]');
        if (!isAvatar && img.src) { data.imageUrl = img.src; break; }
      }

      if (!data.imageUrl) {
        const og = document.querySelector('meta[property="og:image"]');
        if (og?.content?.includes('cdn.bsky.app')) data.imageUrl = og.content;
      }

      if (!data.imageUrl) {
        const tw = document.querySelector('meta[name="twitter:image"]');
        if (tw?.content) data.imageUrl = tw.content;
      }

      return data;
    }
  },

  tumblr: {
    matches: /tumblr\.com/,
    extract() {
      const data = { imageUrl: null, artist: null, avatarUrl: null, sourceUrl: window.location.href, sourceType: 'tumblr' };

      const authorLink = document.querySelector('a[rel="author"]');
      if (authorLink?.textContent.trim()) data.artist = authorLink.textContent.trim();

      if (!data.artist) {
        const urlMatch = window.location.pathname.match(/\/([^\/]+)\/\d+/);
        if (urlMatch) data.artist = urlMatch[1];
      }

      const subdomainMatch = window.location.href.match(/^https?:\/\/([^.]+)\.tumblr\.com/);
      const blog = (subdomainMatch && subdomainMatch[1] !== 'www') ? subdomainMatch[1] : data.artist;
      if (blog) data.avatarUrl = `https://api.tumblr.com/v2/blog/${blog}/avatar/64`;

      const postImage = document.querySelector('article figure:not([aria-label="Avatar"]) img[srcset*="media.tumblr.com"]') ||
                        document.querySelector('article figure:not([aria-label="Avatar"]) img[src*="media.tumblr.com"]');

      if (postImage) {
        if (postImage.srcset) {
          let largestUrl = null, largestWidth = 0;
          for (const part of postImage.srcset.split(',').map(s => s.trim())) {
            const [url, w] = part.split(' ');
            const width = parseInt(w);
            if (width > largestWidth) { largestWidth = width; largestUrl = url; }
          }
          if (largestUrl) data.imageUrl = largestUrl;
        }
        if (!data.imageUrl && postImage.src) data.imageUrl = postImage.src;
      }

      if (!data.imageUrl) {
        const og = document.querySelector('meta[property="og:image"]');
        if (og?.content?.includes('media.tumblr.com')) data.imageUrl = og.content;
      }

      return data;
    }
  }
};

// Generic fallback for unsupported sites
function extractGeneric() {
  const data = { imageUrl: null, artist: null, sourceUrl: window.location.href, sourceType: 'generic' };

  const og = document.querySelector('meta[property="og:image"]');
  if (og?.content) data.imageUrl = og.content;

  if (!data.imageUrl) {
    const tw = document.querySelector('meta[name="twitter:image"]') || document.querySelector('meta[property="twitter:image"]');
    if (tw?.content) data.imageUrl = tw.content;
  }

  const authorMeta = document.querySelector('meta[name="author"]');
  if (authorMeta?.content) data.artist = authorMeta.content;

  return data;
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'extractData') {
    (async () => {
      try {
        const url = window.location.href;
        for (const extractor of Object.values(extractors)) {
          if (extractor.matches.test(url)) {
            sendResponse(await extractor.extract());
            return;
          }
        }
        sendResponse(extractGeneric());
      } catch (err) {
        sendResponse({ error: err.message });
      }
    })();
    return true;
  }
});
