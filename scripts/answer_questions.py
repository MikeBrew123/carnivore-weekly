#!/usr/bin/env python3
"""
Q&A Generator with Scientific Citations

Generates evidence-based answers to common carnivore diet questions
with links to scientific literature.

Uses Claude Haiku for cost-effectiveness (~$0.02 per run)

IMPORTANT: All Q&A answers must pass validation before publishing.
See CONTENT_VALIDATION.md for complete requirements:
- No em-dashes (max 1 per page)
- No AI tell words (delve, robust, leverage, navigate, etc.)
- NO clichés (wellness warrior, take a deep breath, it's important to note)
- Conversational tone with specific examples
- Varied sentence lengths and natural contractions
- Each answer matches assigned persona's authentic voice

PERSONA-SPECIFIC RULES:
- Sarah (Your Carnivore Guide): Say "research shows" or "people report," NEVER "from my clinical observations"
- Marcus (Sales & Partnerships): Data-driven and strategic, avoid forced tech metaphors
- Chloe (Marketing & Community): Focus on people and trends, not technology

Validation Workflow (MUST DO BEFORE PUBLISHING):
1. Run /copy-editor skill - flags AI patterns, sentence structure, readability
2. Run /carnivore-brand skill - checks persona authenticity, voice compliance
3. Fix all issues found
4. Re-validate until both skills pass

Author: Created with Claude Code
Date: 2025-12-26
"""

import os
import json
from pathlib import Path
from dotenv import load_dotenv
from anthropic import Anthropic

from personas_helper import PersonaManager

# Load environment variables from project root
PROJECT_ROOT = Path(__file__).parent.parent
load_dotenv(PROJECT_ROOT / ".env", override=True)

# ============================================================================
# CONFIGURATION
# ============================================================================

ANTHROPIC_API_KEY = os.getenv("ANTHROPIC_API_KEY")
DATA_DIR = PROJECT_ROOT / "data"
ANALYZED_FILE = DATA_DIR / "analyzed_content.json"

# Use Haiku for cost savings
CLAUDE_MODEL = "claude-haiku-4-5-20251001"


# ============================================================================
# Q&A GENERATOR
# ============================================================================


class QAGenerator:
    """Generates evidence-based answers with scientific citations"""

    def __init__(self, api_key: str):
        if not api_key:
            raise ValueError("ANTHROPIC_API_KEY not found")

        self.client = Anthropic(api_key=api_key)
        self.persona_manager = PersonaManager()
        print("✓ Claude Haiku initialized for Q&A generation")
        print("✓ Persona manager initialized")

    def categorize_question(self, question: str) -> tuple:
        """
        Categorize question by type to assign appropriate persona

        Returns: (persona_name, category_type)
        - Health questions -> Sarah (health coach)
        - Strategy questions -> Marcus (sales & partnerships)
        - Community questions -> Chloe (marketing & community)
        """
        question_lower = question.lower()

        # Health-related keywords
        health_keywords = [
            "health",
            "disease",
            "symptom",
            "heal",
            "weight",
            "energy",
            "sleep",
            "digestion",
            "inflammation",
            "autoimmune",
            "nutrition",
            "vitamin",
            "mineral",
            "cholesterol",
            "blood",
            "glucose",
            "hormone",
        ]

        # Strategy/business keywords
        strategy_keywords = [
            "cost",
            "budget",
            "price",
            "afford",
            "business",
            "performance",
            "optimization",
            "efficiency",
            "roi",
            "partner",
            "deal",
            "growth",
            "scale",
        ]

        # Community/social keywords
        community_keywords = [
            "community",
            "social",
            "friend",
            "family",
            "restaurant",
            "dining",
            "travel",
            "trend",
            "influencer",
            "popular",
            "lifestyle",
            "culture",
        ]

        # Count keyword matches
        health_count = sum(1 for kw in health_keywords if kw in question_lower)
        strategy_count = sum(1 for kw in strategy_keywords if kw in question_lower)
        community_count = sum(1 for kw in community_keywords if kw in question_lower)

        # Determine primary category
        if health_count >= strategy_count and health_count >= community_count:
            return ("sarah", "health_question")
        elif strategy_count >= community_count:
            return ("marcus", "strategy_question")
        else:
            return ("chloe", "community_question")

    def generate_answer(self, question: str) -> dict:
        """
        Generate an evidence-based answer with scientific citations
        Uses persona context based on question category
        """
        # Categorize question and get persona
        persona_name, category = self.categorize_question(question)
        persona_context = self.persona_manager.get_persona_context(persona_name)
        persona_signature = self.persona_manager.get_persona_signature(persona_name)

        prompt = f"""You are a nutrition science expert. Answer this carnivore diet question with:
1. A clear, evidence-based answer (2-3 paragraphs)
2. Scientific citations (PubMed links when available)
3. Balanced perspective (acknowledge limitations/debates)

IMPORTANT - Answer as: {persona_context}

CRITICAL - Write like a human, NOT AI:
- NO clichés like "wellness warrior," "take a deep breath," "it's important to note"
- NO em-dashes (—), use periods or commas instead
- CONVERSATIONAL tone - short and direct
- Specific examples over generic advice
- Vary sentence lengths

IMPORTANT PERSONA RESTRICTIONS:
- Sarah: You are a carnivore guide, NOT a coach or clinician. Say "research shows" or "people report," NOT "from my clinical observations"
- Chloe: Avoid tech metaphors. Keep it about people and community, not "tech stacks"

Question: {question}

Provide response in JSON format:
{{
  "answer": "Detailed evidence-based answer...",
  "citations": [
    {{
      "title": "Study title",
      "authors": "Author et al.",
      "year": 2023,
      "url": "https://pubmed.ncbi.nlm.nih.gov/PMID or DOI link",
      "summary": "Brief summary of findings"
    }}
  ],
  "caveats": "Any important caveats or limitations"
}}

Focus on peer-reviewed research. If no direct studies exist, cite related research on low-carb/ketogenic diets."""

        try:
            message = self.client.messages.create(
                model=CLAUDE_MODEL,
                max_tokens=1500,
                messages=[{"role": "user", "content": prompt}],
            )

            response_text = message.content[0].text

            # Extract JSON
            start = response_text.find("{")
            end = response_text.rfind("}") + 1

            if start != -1 and end > start:
                try:
                    answer_data = json.loads(response_text[start:end])
                except json.JSONDecodeError:
                    # JSON parsing failed - try to extract answer field at least
                    import re

                    answer_match = re.search(
                        r'"answer"\s*:\s*"([^"]+(?:\\.[^"]*)*)"', response_text
                    )
                    if answer_match:
                        answer_text = answer_match.group(1).replace("\\n", "\n")
                        answer_data = {"answer": answer_text, "citations": [], "caveats": ""}
                    else:
                        raise ValueError("Could not extract answer from malformed JSON")

                # Add persona signature and category
                answer_data["answered_by"] = persona_signature.strip()
                answer_data["question_category"] = category
                return answer_data
            else:
                raise ValueError("No JSON in response")

        except Exception as e:
            print(f"   ⚠ Error generating answer: {e}")
            return {
                "answer": "Answer pending - check scientific literature for evidence-based information.",
                "citations": [],
                "caveats": "Consult healthcare professionals for personalized advice.",
                "answered_by": persona_signature.strip(),
                "question_category": category,
            }

    def add_qa_to_analysis(self):
        """
        Load common questions and generate answers
        """
        print("\n" + "=" * 70)
        print("📚 Q&A GENERATOR WITH SCIENTIFIC CITATIONS")
        print("=" * 70)

        # Load existing analysis
        print(f"\n📂 Loading analysis...")
        with open(ANALYZED_FILE, "r") as f:
            data = json.load(f)

        # Extract questions from analysis data
        # Supports both legacy nested structure and current flat structure
        questions = []

        # Legacy path: data["analysis"]["community_sentiment"]["common_questions"]
        if "analysis" in data:
            questions = (
                data.get("analysis", {}).get("community_sentiment", {}).get("common_questions", [])
            )

        # Current flat structure: derive questions from trending_topics
        if not questions and "trending_topics" in data:
            print("   Using flat analyzer output — generating questions from trending topics")
            try:
                topics_raw = data["trending_topics"]
                if isinstance(topics_raw, str):
                    # Analyzer may wrap the array in a ```json fence
                    start = topics_raw.find("[")
                    end = topics_raw.rfind("]") + 1
                    if start == -1 or end <= start:
                        raise json.JSONDecodeError("no JSON array found", topics_raw, 0)
                    topics = json.loads(topics_raw[start:end])
                else:
                    topics = topics_raw
                # Convert trending topics into questions
                for topic_obj in topics:
                    topic_name = (
                        topic_obj.get("topic", "")
                        if isinstance(topic_obj, dict)
                        else str(topic_obj)
                    )
                    if topic_name:
                        questions.append(
                            f"What should people know about {topic_name.lower()} on a carnivore diet?"
                        )
            except (json.JSONDecodeError, TypeError, KeyError) as e:
                print(f"   ⚠️ Could not parse trending_topics: {e}")

        if not questions:
            print("✗ No common questions found in analysis")
            return

        print(f"\n🤖 Generating answers for {len(questions)} questions...")

        qa_list = []
        for i, question in enumerate(questions, 1):
            print(f"\n   [{i}/{len(questions)}] {question}")

            answer_data = self.generate_answer(question)

            qa_list.append(
                {
                    "question": question,
                    "answer": answer_data["answer"],
                    "citations": answer_data.get("citations", []),
                    "caveats": answer_data.get("caveats", ""),
                    "answered_by": answer_data.get("answered_by", ""),
                    "question_category": answer_data.get("question_category", ""),
                }
            )

            answered_by = answer_data.get("answered_by", "Unknown")
            print(
                f"      ✓ Answer generated by {answered_by} ({len(answer_data.get('citations', []))} citations)"
            )

        # Add Q&A to analysis (supports both nested and flat structures)
        if "analysis" in data:
            data["analysis"]["qa_section"] = qa_list
        else:
            data["qa_section"] = qa_list

        # Save updated analysis
        print(f"\n💾 Saving updated analysis...")
        with open(ANALYZED_FILE, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2, ensure_ascii=False)

        print("\n" + "=" * 70)
        print("✓ Q&A GENERATION COMPLETE!")
        print("=" * 70)
        print(f"\n📚 Generated {len(qa_list)} Q&A pairs with citations")
        print(f"💰 Cost: ~$0.02 (using Haiku)")
        print(f"📁 Updated: {ANALYZED_FILE}")
        print("\nNext: Run generate_pages.py to update the website!\n")


def main():
    try:
        generator = QAGenerator(ANTHROPIC_API_KEY)
        generator.add_qa_to_analysis()

    except ValueError as e:
        print(f"\n✗ Configuration Error: {e}")

    except FileNotFoundError as e:
        print(f"\n✗ File Error: {e}")

    except KeyboardInterrupt:
        print("\n\n⚠ Interrupted by user")

    except Exception as e:
        print(f"\n✗ Unexpected error: {e}")
        raise


if __name__ == "__main__":
    main()
