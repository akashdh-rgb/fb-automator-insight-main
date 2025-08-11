import type { FacebookPost } from "@/types/facebook";

const GEMINI_API_KEY = import.meta.env.VITE_GEMINI_API_KEY || "AIzaSyCPTQea4JTp8De4iaN_hJ6t6LdGrSNeu7Q";

export interface PostAnalysis {
  postId: string;
  problems: string[];
  improvements: string[];
  contentIdeas: string[];
  qualityScore: number; // 1-10
  engagementScore: number; // 1-10
}

export interface OverallAnalysis {
  summary: string;
  bestPosts: string[];
  worstPosts: string[];
  marketingHealthScore: number; // 1-100
  nextPostIdeas: string[];
  recommendations: string[];
}

function formatPostData(posts: FacebookPost[]): string {
  return posts.map(post => {
    const engagement = post.likes + post.comments + post.shares;
    const date = new Date(post.createdTime).toLocaleDateString();
    return `
Post ID: ${post.id}
Date: ${date}
Message: ${post.message || "No message"}
Likes: ${post.likes}
Comments: ${post.comments}
Shares: ${post.shares}
Reach: ${post.reach || "Unknown"}
Total Engagement: ${engagement}
Has Image: ${post.fullPictureUrl ? "Yes" : "No"}
    `.trim();
  }).join('\n\n');
}

export async function analyzePosts(posts: FacebookPost[]): Promise<PostAnalysis[]> {
  if (!posts.length) return [];

  const postData = formatPostData(posts);
  
  const prompt = `You are a professional Facebook marketing consultant. Analyze the following posts and provide detailed insights for each post.

For each post, provide:
1. Problems Found (2-3 specific issues)
2. Suggested Improvements (2-3 actionable improvements)
3. Content Ideas for Next Posts (2-3 ideas based on this post's performance)

Post Data:
${postData}

Analyze each post individually and provide structured feedback. Focus on:
- Caption quality and engagement
- Hashtag usage and relevance
- Posting timing
- Content type effectiveness
- Audience engagement patterns

Format your response as JSON with this structure:
{
  "analyses": [
    {
      "postId": "post_id",
      "problems": ["problem1", "problem2"],
      "improvements": ["improvement1", "improvement2"],
      "contentIdeas": ["idea1", "idea2"],
      "qualityScore": 7,
      "engagementScore": 6
    }
  ]
}`;

  const maxRetries = 3;
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      console.log(`🔍 Making Gemini API request (attempt ${attempt}/${maxRetries})...`);
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-pro:generateContent?key=${GEMINI_API_KEY}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                {
                  text: prompt
                }
              ]
            }
          ],
          generationConfig: {
            temperature: 0.7,
            maxOutputTokens: 2000
          }
        })
      });

      console.log('📡 Response status:', response.status);

      if (!response.ok) {
        const errorText = await response.text();
        console.error('❌ Gemini API error response:', errorText);
        
        if (response.status === 429) {
          // Check if it's a quota exceeded error
          const errorData = JSON.parse(errorText);
          const isQuotaExceeded = errorData.error?.details?.some((detail: any) => 
            detail.violations?.some((violation: any) => 
              violation.quotaId?.includes('PerDay') || violation.quotaId?.includes('PerMinute')
            )
          );
          
          if (isQuotaExceeded) {
            console.error('❌ Gemini API quota exceeded. Please try again tomorrow or use a different API key.');
            return [];
          }
          
          console.warn(`⚠️ Gemini rate limit reached (attempt ${attempt}/${maxRetries}). Retrying in ${attempt * 2} seconds...`);
          if (attempt < maxRetries) {
            await new Promise(resolve => setTimeout(resolve, attempt * 2000));
            lastError = new Error(`Gemini API error: ${response.status} - ${errorText}`);
            continue;
          }
          return [];
        }
        throw new Error(`Gemini API error: ${response.status} - ${errorText}`);
      }

      const data = await response.json();
      const content = data.candidates[0].content.parts[0].text;
      
      try {
        // Clean the response - remove markdown formatting if present
        let cleanContent = content;
        if (content.includes('```json')) {
          cleanContent = content.replace(/```json\n?/g, '').replace(/```\n?/g, '');
        }
        
        const parsed = JSON.parse(cleanContent);
        return parsed.analyses || [];
      } catch (parseError) {
        console.error('Failed to parse AI response:', parseError);
        console.error('Raw content:', content);
        return [];
      }
    } catch (error) {
      console.error(`AI analysis failed (attempt ${attempt}/${maxRetries}):`, error);
      lastError = error as Error;
      
      if (attempt < maxRetries) {
        console.log(`🔄 Retrying in ${attempt * 2} seconds...`);
        await new Promise(resolve => setTimeout(resolve, attempt * 2000));
      }
    }
  }
  
  console.error('AI analysis failed after all retries:', lastError);
  return [];
}

export async function getOverallAnalysis(posts: FacebookPost[], postAnalyses: PostAnalysis[]): Promise<OverallAnalysis> {
  if (!posts.length) {
    return {
      summary: "No posts available for analysis",
      bestPosts: [],
      worstPosts: [],
      marketingHealthScore: 0,
      nextPostIdeas: [],
      recommendations: []
    };
  }

  const postData = formatPostData(posts);
  const analysesData = postAnalyses.map(a => `Post ${a.postId}: Quality ${a.qualityScore}/10, Engagement ${a.engagementScore}/10`).join('\n');

  const prompt = `You are a professional Facebook marketing consultant. Based on the following post data and individual analyses, provide an overall marketing assessment.

Post Data:
${postData}

Individual Analyses:
${analysesData}

Provide a comprehensive analysis including:
1. Overall Summary (2-3 sentences)
2. Best Performing Posts (top 2-3 post IDs with reasons)
3. Worst Performing Posts (bottom 2-3 post IDs with reasons)
4. Marketing Health Score (1-100)
5. Next Post Ideas (5-7 specific content ideas)
6. Strategic Recommendations (3-5 actionable recommendations)

Format as JSON:
{
  "summary": "overall summary",
  "bestPosts": ["post_id with reason"],
  "worstPosts": ["post_id with reason"],
  "marketingHealthScore": 75,
  "nextPostIdeas": ["idea1", "idea2"],
  "recommendations": ["rec1", "rec2"]
}`;

  const maxRetries = 3;
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      console.log(`🔍 Making Gemini API request for overall analysis (attempt ${attempt}/${maxRetries})...`);
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-pro:generateContent?key=${GEMINI_API_KEY}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                {
                  text: prompt
                }
              ]
            }
          ],
          generationConfig: {
            temperature: 0.7,
            maxOutputTokens: 1500
          }
        })
      });

      console.log('📡 Overall analysis response status:', response.status);

      if (!response.ok) {
        const errorText = await response.text();
        console.error('❌ Gemini API error response for overall analysis:', errorText);
        
        if (response.status === 429) {
          // Check if it's a quota exceeded error
          const errorData = JSON.parse(errorText);
          const isQuotaExceeded = errorData.error?.details?.some((detail: any) => 
            detail.violations?.some((violation: any) => 
              violation.quotaId?.includes('PerDay') || violation.quotaId?.includes('PerMinute')
            )
          );
          
          if (isQuotaExceeded) {
            console.error('❌ Gemini API quota exceeded. Please try again tomorrow or use a different API key.');
            return {
              summary: "API quota exceeded. Please try again tomorrow or use a different API key.",
              bestPosts: [],
              worstPosts: [],
              marketingHealthScore: 0,
              nextPostIdeas: [],
              recommendations: []
            };
          }
          
          console.warn(`⚠️ Gemini rate limit reached (attempt ${attempt}/${maxRetries}). Retrying in ${attempt * 2} seconds...`);
          if (attempt < maxRetries) {
            await new Promise(resolve => setTimeout(resolve, attempt * 2000));
            lastError = new Error(`Gemini API error: ${response.status} - ${errorText}`);
            continue;
          }
          return {
            summary: "Rate limit reached. Please wait and try again.",
            bestPosts: [],
            worstPosts: [],
            marketingHealthScore: 0,
            nextPostIdeas: [],
            recommendations: []
          };
        }
        throw new Error(`Gemini API error: ${response.status} - ${errorText}`);
      }

      const data = await response.json();
      const content = data.candidates[0].content.parts[0].text;
      
      try {
        // Clean the response - remove markdown formatting if present
        let cleanContent = content;
        if (content.includes('```json')) {
          cleanContent = content.replace(/```json\n?/g, '').replace(/```\n?/g, '');
        }
        
        const parsed = JSON.parse(cleanContent);
        return {
          summary: parsed.summary || "Analysis completed",
          bestPosts: parsed.bestPosts || [],
          worstPosts: parsed.worstPosts || [],
          marketingHealthScore: parsed.marketingHealthScore || 50,
          nextPostIdeas: parsed.nextPostIdeas || [],
          recommendations: parsed.recommendations || []
        };
      } catch (parseError) {
        console.error('Failed to parse overall analysis:', parseError);
        console.error('Raw content:', content);
        return {
          summary: "Analysis completed",
          bestPosts: [],
          worstPosts: [],
          marketingHealthScore: 50,
          nextPostIdeas: [],
          recommendations: []
        };
      }
    } catch (error) {
      console.error(`Overall analysis failed (attempt ${attempt}/${maxRetries}):`, error);
      lastError = error as Error;
      
      if (attempt < maxRetries) {
        console.log(`🔄 Retrying overall analysis in ${attempt * 2} seconds...`);
        await new Promise(resolve => setTimeout(resolve, attempt * 2000));
      }
    }
  }
  
  console.error('Overall analysis failed after all retries:', lastError);
  return {
    summary: "Analysis failed after all retries",
    bestPosts: [],
    worstPosts: [],
    marketingHealthScore: 0,
    nextPostIdeas: [],
    recommendations: []
  };
} 