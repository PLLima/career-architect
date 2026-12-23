"""
Unit and pdflatex integration tests for compact local Ollama prompts and
deterministic gold-standard LaTeX scaffolding.
"""

import tempfile
import unittest
from datetime import date
from pathlib import Path

from PIL import Image

from src.prompts.coder_prompts import get_coder_prompt
from src.prompts.local_prompts import (
    get_blueprint_translation_prompt,
    get_local_coder_prompt,
    get_local_coder_retry_prompt,
    get_local_reasoner_prompt,
    get_section_titles,
)
from src.prompts.reasoner_prompts import get_reasoner_prompt
from src.utils.data_sanitizer import compact_professional_data_for_llm
from src.utils.latex_formatting import get_locale_bundle
from src.utils.latex_scaffold import (
    assemble_local_latex_document,
    build_local_latex_scaffold,
    escape_latex_text,
    extract_localized_str,
    format_localized_full_date,
    normalize_https_url,
    sanitize_repaired_latex_body,
)
from src.utils.pdf_compiler import PDFCompiler

_SAMPLE_CANDIDATE = {
    "name": "Ada Lovelace",
    "location": {
        "en": "Paris Area, France",
        "fr": "Région parisienne, France",
        "pt-br": "Região de Paris, França",
    },
    "contact": {
        "phone": "+33 1 02 03 04 05",
        "email": "ada@example.com",
        "linkedin": "linkedin.com/in/ada-lovelace",
        "github": "github.com/adalovelace",
        "website": "adalovelace.dev",
    },
}


class TestLocalPromptsAndScaffold(unittest.TestCase):
    """Verify compact local prompt sizing, single-language isolation, and LaTeX compilation."""

    def test_local_prompts_dramatically_reduce_size_and_isolate_target_language(
        self,
    ) -> None:
        """Verify local prompts cut template overhead by >=80% and avoid cross-language mixing."""
        for strat in (
            "targeted_resume",
            "networking_resume",
            "generalist_online_resume",
            "master_cv",
        ):
            cloud_r = get_reasoner_prompt(
                "Systems Engineer role", _SAMPLE_CANDIDATE, strategy=strat
            )
            local_r = get_local_reasoner_prompt(
                "Systems Engineer role", _SAMPLE_CANDIDATE, strategy=strat
            )
            self.assertLess(len(local_r), len(cloud_r) * 0.25)
            self.assertIn("Target Language: English (en)", local_r)
            self.assertNotIn("Profil professionnel", local_r)
            self.assertNotIn("Resumo Profissional", local_r)

            cloud_c = get_coder_prompt(
                "Blueprint", document_type="resume", strategy=strat
            )
            local_c = get_local_coder_prompt(
                "Blueprint",
                document_type="resume",
                strategy=strat,
                use_scaffold=True,
            )
            self.assertLess(len(local_c), len(cloud_c) * 0.25)
            self.assertIn("SCAFFOLD ACTIVE", local_c)
            self.assertNotIn("Profil professionnel", local_c)

        fr_reasoner = get_local_reasoner_prompt(
            "Stage Ingénieur",
            _SAMPLE_CANDIDATE,
            strategy="targeted_resume",
            target_language="fr",
        )
        self.assertIn("Profil professionnel", fr_reasoner)
        self.assertIn("Action Nouns", fr_reasoner)
        self.assertNotIn("Professional Summary", fr_reasoner)

        pt_coder = get_local_coder_prompt(
            "Blueprint",
            document_type="cover_letter",
            strategy="targeted_resume",
            target_language="pt-br",
        )
        self.assertIn("Target Language: Brazilian Portuguese (pt-br)", pt_coder)
        self.assertIn("Signature.pdf", pt_coder)
        self.assertIn("1st-person past active verbs", pt_coder)

        retry_prompt = get_local_coder_retry_prompt(
            broken_latex=r"\documentclass{article}\begin{document}x\end{document}",
            error_feedback="Line 2: Undefined control sequence",
            document_type="resume",
            strategy="targeted_resume",
            target_language="en",
            page_count=2,
        )
        self.assertIn("Current Compiled Page Count: 2", retry_prompt)
        self.assertIn("Undefined control sequence", retry_prompt)

    def test_every_document_names_its_sections_from_one_table(self) -> None:
        """The prompts, the blueprints and the Master CV say each title the same way."""
        for language in ("en", "fr", "pt-br"):
            sections = get_locale_bundle(language).sections
            titles = get_section_titles(language)
            for key, title in titles.items():
                shared = sections["experience" if key == "experiences" else key]
                self.assertEqual(title, shared.replace(r"\&", "&"), (language, key))
        french = get_section_titles("fr")
        self.assertEqual(french["experiences"], "Expérience professionnelle")
        self.assertEqual(french["volunteering"], "Engagement associatif et bénévolat")
        self.assertEqual(get_section_titles("pt-br")["volunteering"], "Voluntariado e Liderança")

    def test_models_keep_skill_names_as_the_database_writes_them(self) -> None:
        """No language asks the model to recase a skill."""
        for language in ("en", "fr", "pt-br"):
            prompt = get_blueprint_translation_prompt(
                "## Skills", {}, "", source_language="en", target_language=language
            )
            self.assertIn("skill names exactly as the blueprint writes them", prompt)
            self.assertNotIn("Title Case skills", prompt)
            self.assertNotIn("lowercase", prompt)

    def test_scaffold_enforces_gold_standard_variants_and_privacy(self) -> None:
        """Verify crimson identity, black name, privacy phone omission, and cover-letter header."""
        anglo = build_local_latex_scaffold(
            _SAMPLE_CANDIDATE,
            strategy="targeted_resume",
            document_type="resume",
            target_language="en",
            cultural_standard="anglo_saxon",
        )
        self.assertFalse(anglo.includes_photo)
        self.assertIn(r"\definecolor{primary}{RGB}{165, 39, 51}", anglo.prefix)
        self.assertIn(r"\usepackage{lmodern}", anglo.prefix)
        self.assertIn(r"\pdfinfoomitdate=1", anglo.prefix)
        self.assertIn(r"{\huge \textbf{Ada Lovelace}}", anglo.prefix)
        self.assertIn(r"\href{mailto:ada@example.com}{ada@example.com}", anglo.prefix)
        self.assertIn("+33 1 02 03 04 05", anglo.prefix)
        self.assertNotIn("tikzpicture", anglo.prefix)

        generalist_fr = build_local_latex_scaffold(
            _SAMPLE_CANDIDATE,
            strategy="generalist_online_resume",
            document_type="resume",
            target_language="fr",
            cultural_standard="continental",
        )
        self.assertTrue(generalist_fr.includes_photo)
        self.assertNotIn("+33 1 02 03 04 05", generalist_fr.prefix)
        self.assertIn(r"\frenchbsetup{StandardItemLabels=true}", generalist_fr.prefix)
        self.assertIn("ProfilePhoto_light.jpg", generalist_fr.prefix)
        self.assertIn("tikzpicture", generalist_fr.prefix)

        master = build_local_latex_scaffold(
            _SAMPLE_CANDIDATE,
            strategy="master_cv",
            document_type="resume",
            target_language="pt-br",
        )
        self.assertIn(r"\usepackage{needspace}", master.prefix)
        self.assertIn(r"\let\needspace\Needspace", master.prefix)
        self.assertIn(r"\usepackage[brazil]{babel}", master.prefix)
        self.assertIn("ProfilePhoto.jpg", master.prefix)

        letter = build_local_latex_scaffold(
            _SAMPLE_CANDIDATE,
            strategy="targeted_resume",
            document_type="cover_letter",
            target_language="fr",
            current_date=date(2026, 12, 14),
        )
        self.assertFalse(letter.includes_photo)
        self.assertIn(r"\textcolor{primary}{\hrule}", letter.prefix)
        self.assertIn("14 décembre 2026", letter.prefix)
        self.assertNotIn("fontawesome5", letter.prefix)

    def test_assemble_local_latex_strips_duplicates_annotations_and_closes_itemize(
        self,
    ) -> None:
        """Verify assembly cleans fences, duplicate preambles/headers, tags, and open lists."""
        scaffold = build_local_latex_scaffold(
            _SAMPLE_CANDIDATE,
            strategy="targeted_resume",
            document_type="resume",
            target_language="en",
            cultural_standard="anglo_saxon",
        )
        messy_output = (
            "<think>checking</think>\n"
            "```latex\n"
            "\\documentclass{article}\n"
            "\\begin{document}\n"
            "{\\centering {\\huge \\textbf{Candidate Name}}\\par}\n"
            "\\section{Professional Summary}\n"
            '\\noindent\\hspace*{1.2em}Backend engineer [TARGET MATCH] [Why?](#why "Strong fit").\n'
            "\\section{Experience}\n"
            "\\resumeExperience{Acme}{Paris}{Intern}{Jun 2025 -- Aug 2025}\n"
            "\\begin{itemize}[leftmargin=0.22in, label=\\textbullet]\n"
            "\\item Built low-latency APIs.\n"
            "```"
        )

        assembled = assemble_local_latex_document(scaffold, messy_output)
        self.assertNotIn("Candidate Name", assembled)
        self.assertNotIn("[TARGET MATCH]", assembled)
        self.assertNotIn("[Why?]", assembled)
        self.assertEqual(assembled.count(r"\documentclass"), 1)
        self.assertEqual(assembled.count(r"\begin{document}"), 1)
        self.assertEqual(assembled.count(r"\end{document}"), 1)
        self.assertEqual(
            assembled.count(r"\begin{itemize}"),
            assembled.count(r"\end{itemize}"),
        )
        self.assertEqual(escape_latex_text("R&D_100%"), r"R\&D\_100\%")

    def test_assembled_local_scaffolds_compile_cleanly_with_pdflatex(self) -> None:
        """Verify body-only outputs wrapped in resume and cover-letter scaffolds compile."""
        resume_body = (
            "\\section{Professional Summary}\n"
            "\\noindent\\hspace*{1.2em}Systems engineer specializing in "
            "\\textbf{C++} and \\textbf{Python}.\n"
            "\\section{Education}\n"
            "\\resumeExperience{CentraleSupélec}{France}{M.Sc. Engineering}"
            "{Expected: Jun 2027}\n"
            "\\begin{itemize}[leftmargin=0.22in, label=\\textbullet, "
            "topsep=1pt, itemsep=0.5pt, parsep=0pt]\n"
            "\\item Focused on distributed systems and machine learning.\n"
            "\\end{itemize}"
        )
        letter_body = (
            "\\textbf{Engineering Recruiting Team}\\\\\n"
            "Acme Corp\\\\\n"
            "Paris, France\n"
            "\\vspace{3mm}\n\n"
            "Dear Hiring Team,\n\n"
            "I am writing to apply for the \\textbf{Software Engineer Intern} role.\n\n"
            "Sincerely,\n\n"
            "Ada Lovelace"
        )

        with tempfile.TemporaryDirectory() as tmpdir:
            compiler = PDFCompiler(output_dir=tmpdir)
            for doc_type, strat, std, lang, body in (
                ("resume", "targeted_resume", "anglo_saxon", "en", resume_body),
                ("resume", "generalist_online_resume", "continental", "fr", resume_body),
                ("resume", "master_cv", "continental", "pt-br", resume_body),
                ("cover_letter", "targeted_resume", "anglo_saxon", "en", letter_body),
            ):
                scaffold = build_local_latex_scaffold(
                    _SAMPLE_CANDIDATE,
                    strategy=strat,
                    document_type=doc_type,
                    target_language=lang,
                    cultural_standard=std,
                )
                full_tex = assemble_local_latex_document(scaffold, body)
                result = compiler.compile_detailed(
                    full_tex,
                    document_type=doc_type,
                    language=lang,
                    role="engineer",
                    company="acme",
                    country="france",
                    strategy=strat,
                )
                self.assertTrue(
                    result.success,
                    f"Failed compiling {doc_type}/{strat}/{std}/{lang}: {result.diagnostics}",
                )
                self.assertEqual(result.page_count, 1)

    def test_assemble_repairs_markdown_headings_bold_ampersands_and_nested_itemize(
        self,
    ) -> None:
        """
        Verify deterministic assembly turns real qwen3.5:4b slips (raw `**bold**`,
        `**Section**`, bare `&`, and unclosed `itemize` before next entry) into
        zero-error compilable LaTeX.
        """
        scaffold = build_local_latex_scaffold(
            _SAMPLE_CANDIDATE,
            strategy="targeted_resume",
            document_type="resume",
            target_language="en",
            cultural_standard="anglo_saxon",
        )
        raw_slips = (
            "**Technical & Language Skills**\n"
            "\\begin{itemize}[leftmargin=0pt, label={}]\n"
            "\\item **Languages & Tools:** C++, Python\n"
            "**Experience**\n"
            "\\resumeExperience{Acme}{Paris}{Intern}{Jun 2025 -- Sep 2025}\n"
            "\\begin{itemize}[leftmargin=0.22in, label=\\textbullet]\n"
            "\\item Cut latency by **31\\%** using **C++**.\n"
            "\\resumeExperience{Beta}{Lyon}{Intern}{Jan 2025 -- May 2025}\n"
            "\\begin{itemize}[leftmargin=0.22in, label=\\textbullet]\n"
            "\\item Built **Python** tooling.\n"
        )
        assembled = assemble_local_latex_document(scaffold, raw_slips)
        self.assertIn(r"\section{Technical \& Language Skills}", assembled)
        self.assertIn(r"\section{Experience}", assembled)
        self.assertIn(r"\textbf{Languages \& Tools:}", assembled)
        self.assertIn(r"\textbf{31\%}", assembled)
        self.assertNotIn("**", assembled)
        self.assertEqual(
            assembled.count(r"\begin{itemize}"),
            assembled.count(r"\end{itemize}"),
        )

        with tempfile.TemporaryDirectory() as tmpdir:
            res = PDFCompiler(output_dir=tmpdir).compile_detailed(
                assembled,
                document_type="resume",
                language="en",
                strategy="targeted_resume",
            )
            self.assertTrue(res.success, f"Expected clean compile: {res.diagnostics}")
            self.assertEqual(res.page_count, 1)

    def test_scaffold_edge_cases_dates_urls_photos_tabular_and_empty_inputs(
        self,
    ) -> None:
        """Verify edge branches across dates, URLs, photos, networking geometry, and assembly."""
        self.assertEqual(
            format_localized_full_date("fr", date(2026, 5, 1)), "1er mai 2026"
        )
        self.assertEqual(
            format_localized_full_date("pt-br", date(2026, 3, 9)),
            "9 de março de 2026",
        )
        self.assertEqual(
            format_localized_full_date("en", date(2026, 12, 14)),
            "December 14, 2026",
        )
        self.assertEqual(normalize_https_url("   "), ("", ""))
        self.assertEqual(extract_localized_str("  Plain  ", "en"), "Plain")
        self.assertEqual(extract_localized_str({"de": "Berlin"}, "fr"), "Berlin")
        self.assertEqual(extract_localized_str(123, "en"), "")

        # Explicit custom photo + networking continental/anglo geometry
        custom_net = build_local_latex_scaffold(
            _SAMPLE_CANDIDATE,
            strategy="networking_resume",
            target_language="en",
            cultural_standard="continental",
            profile_photo_filename="CustomHeadshot.jpg",
        )
        self.assertTrue(custom_net.includes_photo)
        self.assertIn("CustomHeadshot.jpg", custom_net.prefix)
        self.assertIn("left=0.48in", custom_net.prefix)

        anglo_net = build_local_latex_scaffold(
            _SAMPLE_CANDIDATE,
            strategy="networking_resume",
            target_language="en",
            cultural_standard="anglo_saxon",
            profile_photo_filename="NONE",
        )
        self.assertFalse(anglo_net.includes_photo)
        self.assertIn("left=0.60in", anglo_net.prefix)

        # Missing sanitized_data / empty candidate name + empty body assembly
        empty_sc = build_local_latex_scaffold(
            None,
            strategy="targeted_resume",
            cultural_standard="continental",
            profile_photo_filename="ProfilePhoto.jpg",
        )
        self.assertEqual(empty_sc.candidate_name, "")
        self.assertIn(r"\end{document}", assemble_local_latex_document(empty_sc, "   "))

        empty_anglo = build_local_latex_scaffold(
            {"name": "", "contact": {"linkedin": "   "}},
            strategy="targeted_resume",
            cultural_standard="anglo_saxon",
        )
        self.assertEqual(empty_anglo.candidate_name, "")

        # Preserve SEEKING headline, tabular &, nested itemize closing, preamble salvage
        seeking_body = (
            "\\noindent\\textbf{SEEKING INTERNSHIP -- 6 MONTHS}\\\\\n"
            "\\section{Summary}\n"
            "\\begin{tabular}{ll}\nA & B\\\\\n\\end{tabular}\n"
            "\\begin{itemize}\n\\item One\n"
            "\\begin{itemize}\n\\item Nested\n"
        )
        assembled_seeking = assemble_local_latex_document(anglo_net, seeking_body)
        self.assertIn("SEEKING INTERNSHIP", assembled_seeking)
        self.assertIn("A & B", assembled_seeking)
        self.assertEqual(
            assembled_seeking.count(r"\begin{itemize}"),
            assembled_seeking.count(r"\end{itemize}"),
        )

        # Salvage preamble without \begin{document}
        salvaged = assemble_local_latex_document(
            anglo_net,
            "\\documentclass{article}\n\\usepackage{xcolor}\n\\section{Summary}\nHello",
        )
        self.assertIn(r"\section{Summary}", salvaged)
        self.assertEqual(salvaged.count(r"\documentclass"), 1)

        # Continental targeted_resume prompt + cover letter retry with unknown page_count
        cont_prompt = get_local_reasoner_prompt(
            "Cultural Standard: Continental\nRole: Embedded",
            _SAMPLE_CANDIDATE,
            strategy="targeted_resume",
            target_language="en",
            cloud_quality=True,
        )
        self.assertIn("Continental 1-page budget", cont_prompt)
        self.assertIn("Linguistic & Stylistic Mastery", cont_prompt)

        cl_prompt = get_local_reasoner_prompt(
            "Role: Embedded",
            _SAMPLE_CANDIDATE,
            document_type="cover_letter",
            target_language="en",
            cloud_quality=True,
        )
        self.assertIn("Letter Framing", cl_prompt)
        self.assertIn("Linguistic & Stylistic Mastery", cl_prompt)

        retry_unknown = get_local_coder_retry_prompt(
            broken_latex="TEX",
            error_feedback="ERR",
            page_count=None,
        )
        self.assertIn("unknown", retry_unknown)

    def test_scaffold_fixes_hash_escaping_achievement_wrap_parindent_and_dup_sig(
        self,
    ) -> None:
        """Verify C# escaping, flush-right wrapped achievements, zero parindent, and sig dedup."""
        resume_scaffold = build_local_latex_scaffold(
            _SAMPLE_CANDIDATE,
            strategy="targeted_resume",
            document_type="resume",
            target_language="en",
            cultural_standard="anglo_saxon",
        )
        self.assertIn(r"\setlength{\parindent}{0pt}", resume_scaffold.prefix)
        self.assertIn(r"\setlist[itemize]", resume_scaffold.prefix)
        self.assertIn(r"\newcommand{\resumeAchievement}", resume_scaffold.prefix)

        master_scaffold = build_local_latex_scaffold(
            _SAMPLE_CANDIDATE,
            strategy="master_cv",
            document_type="resume",
            target_language="fr",
        )
        self.assertIn(r"\widowpenalty=10000", master_scaffold.prefix)
        self.assertIn(r"\clubpenalty=10000", master_scaffold.prefix)

        body_with_hash_and_long_ach = (
            "\\section{Technical \\& Language Skills}\n"
            "\\begin{itemize}[leftmargin=0pt, label={}]\n"
            "\\item \\textbf{Frameworks:} Unity/C#, F#, Python\n"
            "\\end{itemize}\n"
            "\\section{Achievements}\n"
            "\\resumeAchievement{\\textbf{Long Competition Name With Many Words} "
            "\\textbar{} \\textit{Bronze Medal -- Association Kangourou}}{2018 \\& 2019}\n"
            "\\par\\vspace{0.6mm}\\noindent\\textbf{Second Long Award Title} "
            "\\textbar{} \\textit{1st Place Winner -- Industry Jury} "
            "\\hfill \\textcolor{darkgray}{\\mbox{Oct 2026}}\\par\n"
        )
        assembled_resume = assemble_local_latex_document(
            resume_scaffold, body_with_hash_and_long_ach
        )
        self.assertIn(r"Unity/C\#, F\#", assembled_resume)
        self.assertIn(r"\parfillskip=0pt\finalhyphendemerits=0\par}", assembled_resume)

        with tempfile.TemporaryDirectory() as tmpdir:
            res = PDFCompiler(output_dir=tmpdir).compile_detailed(
                assembled_resume,
                document_type="resume",
                language="en",
                strategy="targeted_resume",
            )
            self.assertTrue(res.success, f"Expected clean C# compile: {res.diagnostics}")
            self.assertEqual(res.page_count, 1)

        letter_scaffold = build_local_latex_scaffold(
            _SAMPLE_CANDIDATE,
            strategy="targeted_resume",
            document_type="cover_letter",
            target_language="en",
        )
        dup_sig_body = (
            "Dear Hiring Team,\n\n"
            "I apply for the role.\n\n"
            "Sincerely,\\\\\n"
            "Ada Lovelace\\\\\n"
            "\\includegraphics[height=1.4cm]{Signature.pdf}\\\\\n"
            "Ada Lovelace"
        )
        assembled_letter = assemble_local_latex_document(letter_scaffold, dup_sig_body)
        # Candidate name appears once in header, once in hypersetup, and once below signature
        body_part = assembled_letter.split("Sincerely,", 1)[1]
        self.assertEqual(body_part.count("Ada Lovelace"), 1)

    def test_local_budget_compaction_and_prompt_guardrails(self) -> None:
        """Verify local JD compaction trims 8K payloads and prompts block .00 integers."""
        projects = [
            {
                "name": f"Project {idx} {'Quant Risk' if idx in (1, 3, 5) else 'Web'}",
                "timeline": {"endDate": f"202{min(idx, 6)}-06"},
                "briefDescription": f"Brief summary {idx}.",
                "detailedDescription": [f"Detailed bullet A {idx}.", f"Detailed bullet B {idx}."],
                "techStackRefs": ["Python", "C++"] if idx in (1, 3, 5) else ["HTML"],
            }
            for idx in range(1, 12)
        ]
        experiences = [
            {
                "company": f"Corp {idx}",
                "title": f"Role {idx}",
                "timeline": {"endDate": "Present" if idx == 1 else f"202{min(idx, 6)}-08"},
                "briefDescription": f"Brief exp {idx}.",
                "detailedDescription": [f"Detailed exp {idx}."],
                "techStackRefs": ["C++"] if idx <= 2 else ["Notion"],
            }
            for idx in range(1, 8)
        ]
        payload = {
            "name": "Ada Lovelace",
            "projects": ["non-dict-item", *projects],
            "experiences": experiences,
            "volunteering": [{"org": "V"}],
            "interests": [{"name": "Chess"}],
            "achievements": [
                {"event": f"Award {i}", "dateIssued": [f"202{i % 7}-05"]}
                for i in range(6)
            ],
        }
        jd = "Quantitative Risk Research Analyst Python C++ backtesting"

        comp_res = compact_professional_data_for_llm(
            payload,
            "targeted_resume",
            "resume",
            cultural_standard="anglo_saxon",
            local_budget_jd=jd,
        )
        self.assertNotIn("volunteering", comp_res)
        self.assertNotIn("interests", comp_res)
        self.assertEqual(len(comp_res["projects"]), 8)
        self.assertEqual(len(comp_res["experiences"]), 6)
        det_projs = [
            p for p in comp_res["projects"]
            if isinstance(p, dict) and "detailedDescription" in p
        ]
        self.assertEqual(len(det_projs), 3)
        self.assertTrue(all("Quant Risk" in p["name"] for p in det_projs))

        comp_cl = compact_professional_data_for_llm(
            payload,
            "targeted_resume",
            "cover_letter",
            cultural_standard="anglo_saxon",
            local_budget_jd=jd,
        )
        self.assertEqual(len(comp_cl["projects"]), 6)
        self.assertEqual(len(comp_cl["experiences"]), 5)
        self.assertEqual(len(comp_cl["achievements"]), 4)

        en_prompt = get_local_reasoner_prompt(
            jd, comp_res, strategy="targeted_resume", target_language="en"
        )
        self.assertIn("NEVER append .00", en_prompt)
        self.assertIn("courseworkEndDate", en_prompt)
        self.assertIn("reverse-chronologically", en_prompt)
        self.assertIn("NEVER merge all technical skills into one line", en_prompt)
        self.assertIn("OUTPUT FORMAT (MANDATORY)", en_prompt)
        self.assertIn("NEVER output LaTeX commands", en_prompt)

        cl_reasoner = get_local_reasoner_prompt(
            jd,
            comp_cl,
            strategy="targeted_resume",
            document_type="cover_letter",
            target_language="en",
        )
        self.assertIn("OUTPUT FORMAT (MANDATORY)", cl_reasoner)
        self.assertIn("NEVER output LaTeX commands", cl_reasoner)

        cl_coder = get_local_coder_prompt(
            "Blueprint body",
            strategy="targeted_resume",
            document_type="cover_letter",
            target_language="en",
        )
        self.assertIn("spaced ` -- ` en-dashes for parenthetical clauses", cl_coder)

    def test_single_month_timeline_collapse_and_repaired_body_sanitizer(self) -> None:
        """Verify startDate==endDate collapse across strategies and post-repair escaping."""
        raw_profile = {
            "name": "Ada Lovelace",
            "projects": [
                {
                    "name": "Hackathon Project",
                    "timeline": {"startDate": "2026-12", "endDate": "2026-12"},
                    "briefDescription": "Built in 48 hours.",
                },
                {
                    "name": "Multi-Month Project",
                    "timeline": {"startDate": "2026-01", "endDate": "2026-06"},
                    "briefDescription": "Semester engineering project.",
                },
            ],
            "experiences": [
                {
                    "company": "Lab",
                    "title": "Workshop Lead",
                    "timeline": {"startDate": "2025-11", "endDate": "2025-11"},
                    "briefDescription": "Led C++ lab.",
                }
            ],
        }

        for strat, doc_type in (
            ("master_cv", "resume"),
            ("targeted_resume", "resume"),
            ("targeted_resume", "cover_letter"),
        ):
            compacted = compact_professional_data_for_llm(raw_profile, strat, doc_type)
            hack_timeline = compacted["projects"][0]["timeline"]
            self.assertNotIn("startDate", hack_timeline)
            self.assertEqual(hack_timeline["endDate"], "2026-12")
            multi_timeline = compacted["projects"][1]["timeline"]
            self.assertEqual(multi_timeline["startDate"], "2026-01")
            self.assertEqual(multi_timeline["endDate"], "2026-06")
            exp_timeline = compacted["experiences"][0]["timeline"]
            self.assertNotIn("startDate", exp_timeline)
            self.assertEqual(exp_timeline["endDate"], "2025-11")

        # Fragment without \begin{document} is left untouched
        self.assertEqual(sanitize_repaired_latex_body("C# & R"), "C# & R")

        # Full LaTeX preserves preamble #1..#4, comments, and tabular/align &
        repaired_doc = (
            "\\documentclass{article}\n"
            "\\newcommand{\\pair}[2]{\\textbf{#1} -- #2}\n"
            "\\begin{document}\n"
            "% Keep comment C# & raw\n"
            "\\textbf{Languages:} Unity/C#, Research & Risk\n"
            "\\begin{tabular}{ll} A & B \\end{tabular}\n"
            "\\begin{tabular}{ll}\n"
            "C & D \\\\\n"
            "\\end{tabular}\n"
            "\\end{document}\n"
        )
        sanitized = sanitize_repaired_latex_body(repaired_doc)
        self.assertIn(r"\newcommand{\pair}[2]{\textbf{#1} -- #2}", sanitized)
        self.assertIn("% Keep comment C# & raw", sanitized)
        self.assertIn(r"\textbf{Languages:} Unity/C\#, Research \& Risk", sanitized)
        self.assertIn(r"\begin{tabular}{ll} A & B \end{tabular}", sanitized)
        self.assertIn("C & D \\\\", sanitized)
        self.assertTrue(sanitized.endswith("\n"))

    def test_free_tier_only_coursework_collapse_and_anglo_floor(self) -> None:
        """
        Verify courseworkEndDate collapse and Anglo-Saxon completeness floor apply
        strictly to Gemini Free Tier guardrails, leaving Paid and Local untouched.
        """
        edu_profile = {
            "name": "Ada Lovelace",
            "education": [
                {
                    "institution": "CentraleSupélec",
                    "degree": "Master of Engineering",
                    "ongoing": True,
                    "timeline": {
                        "startDate": "2025-09",
                        "courseworkEndDate": "2027-06",
                        "endDate": "2028-12",
                    },
                },
                {
                    "institution": "UFRGS",
                    "degree": "Bachelor of Computer Engineering",
                    "ongoing": True,
                    "timeline": {
                        "startDate": "2023-03",
                        "endDate": "2028-12",
                    },
                },
            ],
        }

        # Paid / Local default preserves courseworkEndDate untouched
        paid_compacted = compact_professional_data_for_llm(
            edu_profile, "targeted_resume", "resume", cultural_standard="anglo_saxon"
        )
        self.assertEqual(
            paid_compacted["education"][0]["timeline"]["courseworkEndDate"], "2027-06"
        )
        self.assertEqual(
            paid_compacted["education"][0]["timeline"]["endDate"], "2028-12"
        )

        # Free-Tier-only opt-in collapses courseworkEndDate -> endDate
        free_compacted = compact_professional_data_for_llm(
            edu_profile,
            "targeted_resume",
            "resume",
            cultural_standard="anglo_saxon",
            collapse_coursework_end_date=True,
        )
        self.assertNotIn(
            "courseworkEndDate", free_compacted["education"][0]["timeline"]
        )
        self.assertEqual(
            free_compacted["education"][0]["timeline"]["endDate"], "2027-06"
        )
        self.assertEqual(
            free_compacted["education"][1]["timeline"]["endDate"], "2028-12"
        )

        # Anglo-Saxon completeness floor ONLY injected when free_tier_guardrails=True
        paid_r = get_local_reasoner_prompt(
            "Quant Analyst Python",
            paid_compacted,
            strategy="targeted_resume",
            target_language="en",
            cloud_quality=True,
            free_tier_guardrails=False,
        )
        self.assertNotIn("FREE-TIER ANGLO-SAXON COMPLETENESS FLOOR", paid_r)

        free_r = get_local_reasoner_prompt(
            "Quant Analyst Python",
            free_compacted,
            strategy="targeted_resume",
            target_language="en",
            cloud_quality=True,
            free_tier_guardrails=True,
        )
        self.assertIn("FREE-TIER ANGLO-SAXON COMPLETENESS FLOOR", free_r)

        cont_free_r = get_local_reasoner_prompt(
            "Cultural Standard: Continental\nRole: Quant Analyst",
            free_compacted,
            strategy="targeted_resume",
            target_language="en",
            cloud_quality=True,
            free_tier_guardrails=True,
        )
        self.assertNotIn("FREE-TIER ANGLO-SAXON COMPLETENESS FLOOR", cont_free_r)

        paid_c = get_local_coder_prompt(
            "Blueprint",
            strategy="targeted_resume",
            target_language="en",
            cultural_standard="anglo_saxon",
            cloud_quality=True,
            free_tier_guardrails=False,
        )
        self.assertNotIn("FREE-TIER ANGLO-SAXON RENDERING FLOOR", paid_c)

        free_c = get_local_coder_prompt(
            "Blueprint",
            strategy="targeted_resume",
            target_language="en",
            cultural_standard="anglo_saxon",
            cloud_quality=True,
            free_tier_guardrails=True,
        )
        self.assertIn("FREE-TIER ANGLO-SAXON RENDERING FLOOR", free_c)


class TestCoverLetterSignature(unittest.TestCase):
    """A generated letter keeps the signature the prompt asks for."""

    SIGNATURE = "\\includegraphics[height=1.4cm]{Signature.pdf}"

    def _assemble(self, ending: str) -> str:
        scaffold = build_local_latex_scaffold(
            _SAMPLE_CANDIDATE,
            strategy="targeted_resume",
            document_type="cover_letter",
            target_language="en",
        )
        body = "Dear Hiring Team,\n\nI apply for the role.\n\n" + ending
        return assemble_local_latex_document(scaffold, body)

    def _ending(self, letter: str) -> str:
        return letter.split("I apply for the role.", 1)[1].split("\\end{document}", 1)[0].strip()

    def test_a_signature_the_model_left_out_comes_back_above_the_name(self) -> None:
        """A letter of December 22, 2026 ended this way."""
        letter = self._assemble("\\vspace{1.5mm}\nSincerely,\\\\[5mm]\nAda Lovelace\n")
        self.assertEqual(
            self._ending(letter),
            f"\\vspace{{1.5mm}}\nSincerely,\\\\[1.5mm]\n{self.SIGNATURE}\\\\\nAda Lovelace",
        )

    def test_a_bold_name_and_a_line_break_after_it_are_handled(self) -> None:
        """The name is kept as the model wrote it, without a break after the last line."""
        letter = self._assemble("Sincerely,\\\\\n\\textbf{Ada Lovelace}\\\\\n")
        self.assertEqual(
            self._ending(letter),
            f"Sincerely,\\\\[1.5mm]\n{self.SIGNATURE}\\\\\n\\textbf{{Ada Lovelace}}",
        )

    def test_a_name_in_its_own_paragraph_gets_paragraph_breaks(self) -> None:
        """A line break after a paragraph break would stop pdflatex."""
        letter = self._assemble("Sincerely,\n\nAda Lovelace")
        self.assertEqual(
            self._ending(letter),
            f"Sincerely,\n\n\\par\\noindent{self.SIGNATURE}\\par\\noindent Ada Lovelace",
        )

    def test_a_letter_with_a_signature_or_another_ending_is_left_alone(self) -> None:
        """Only a missing signature before the printed name is restored."""
        signed = f"Sincerely,\\\\[1mm]\n{self.SIGNATURE}\\\\\nAda Lovelace"
        self.assertEqual(self._ending(self._assemble(signed)), signed)
        unsigned = "Sincerely,\\\\[5mm]\nThe candidate"
        self.assertEqual(self._ending(self._assemble(unsigned)), unsigned)

    def test_restored_letters_compile_with_or_without_the_signature_file(self) -> None:
        """Real pdflatex on both layouts, before and after the signature exists."""
        endings = ("Sincerely,\\\\[5mm]\nAda Lovelace\n", "Sincerely,\n\nAda Lovelace\n")
        with tempfile.TemporaryDirectory() as tmp:
            assets = Path(tmp, "assets")
            assets.mkdir()
            for has_signature in (False, True):
                if has_signature:
                    Image.new("RGB", (60, 20), "white").save(
                        assets / "Signature.pdf", format="PDF"
                    )
                for ending in endings:
                    with self.subTest(has_signature=has_signature, ending=ending):
                        result = PDFCompiler(
                            output_dir=str(Path(tmp, "out")), assets_dir=str(assets)
                        ).compile_detailed(self._assemble(ending), document_type="cover_letter")
                        self.assertTrue(result.success, msg=result.log_output)
                        self.assertEqual(result.diagnostics, ())
                        self.assertEqual("Signature.pdf>" in result.log_output, has_signature)


class TestCoverLetterDate(unittest.TestCase):
    """The scaffold prints the date, so a letter never shows a second one."""

    RECIPIENT = "\\textbf{Hiring Team}\\\\\nAnalytical Engines\\\\\nParis"
    TEXT = "I apply for the role, and I am available from July 1, 2027."

    def _assemble(self, opening: str, language: str = "en") -> str:
        scaffold = build_local_latex_scaffold(
            _SAMPLE_CANDIDATE,
            strategy="targeted_resume",
            document_type="cover_letter",
            target_language=language,
            current_date=date(2026, 12, 22),
        )
        return assemble_local_latex_document(
            scaffold, f"{opening}\n\nDear Hiring Team,\n\n{self.TEXT}\n\nSincerely,"
        )

    def test_a_date_the_model_repeats_is_removed(self) -> None:
        """A letter of December 22, 2026 showed its date twice."""
        expected = self._assemble(self.RECIPIENT)
        for repeated in (
            "December 22, 2026\n\n\\vspace{3mm}\n",
            "\\today\\\\[3mm]\n",
            "\\noindent\\textcolor{darkgray}{Paris, December 22nd, 2026}\n\n",
            "\\begin{flushright}December 21, 2026\\end{flushright}\n",
        ):
            with self.subTest(repeated=repeated):
                self.assertEqual(self._assemble(repeated + self.RECIPIENT), expected)

    def test_french_and_portuguese_dates_are_recognized(self) -> None:
        """Both languages write the day first, often after the city."""
        for language, repeated, printed in (
            ("fr", "Paris, le 22 décembre 2026", "22 décembre 2026"),
            ("pt-br", "22 de dezembro de 2026", "22 de dezembro de 2026"),
        ):
            with self.subTest(language=language):
                letter = self._assemble(f"{repeated}\n\n{self.RECIPIENT}", language)
                self.assertEqual(letter, self._assemble(self.RECIPIENT, language))
                self.assertEqual(letter.count(printed), 1)

    def test_a_date_after_the_recipient_goes_and_dates_in_the_text_stay(self) -> None:
        """Only a line of its own above the first paragraph is a repeated date."""
        letter = self._assemble(f"{self.RECIPIENT}\n\nDecember 22, 2026")
        self.assertEqual(letter.count("December 22, 2026"), 1)
        self.assertIn(self.TEXT, letter)
        long_text = "I built a pipeline and measured its results with care for years.\nJuly 1, 2027"
        self.assertIn(long_text, self._assemble(f"{self.RECIPIENT}\n\n{long_text}"))

    def test_letters_compile_after_the_date_is_removed(self) -> None:
        """Real pdflatex on a date line, a date environment and a date after a line break."""
        openings = (
            f"December 22, 2026\n\n\\vspace{{3mm}}\n{self.RECIPIENT}",
            f"\\begin{{flushright}}\nDecember 22, 2026\n\\end{{flushright}}\n{self.RECIPIENT}",
            f"{self.RECIPIENT}\\\\\nDecember 22, 2026",
        )
        with tempfile.TemporaryDirectory() as tmp:
            for opening in openings:
                with self.subTest(opening=opening):
                    letter = self._assemble(opening)
                    self.assertEqual(letter.count("December 22, 2026"), 1)
                    result = PDFCompiler(output_dir=tmp).compile_detailed(
                        letter, document_type="cover_letter"
                    )
                    self.assertTrue(result.success, msg=result.log_output)
                    self.assertEqual(result.diagnostics, ())

    def test_the_prompt_says_the_date_is_already_printed(self) -> None:
        """Without the scaffold the model still has to write it."""
        note = "NEVER write the letter's date"
        self.assertIn(note, get_local_coder_prompt("Blueprint", document_type="cover_letter"))
        self.assertNotIn(
            note,
            get_local_coder_prompt("Blueprint", document_type="cover_letter", use_scaffold=False),
        )


if __name__ == "__main__":
    unittest.main()
