"""
The tools and methods that job postings in technology and quantitative finance ask for, and
whether the Career Database proves them, without a model. A list of names is needed to see also
what is missing; the skills of the person are looked for next to it.
"""

from __future__ import annotations

import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from functools import lru_cache
from typing import Any, Final

from src.utils.latex_formatting import nfkd_key
from src.utils.latex_scaffold import extract_localized_str
from src.utils.match_career import Career, find_tool
from src.utils.named_tools import is_in_text, spellings_of

# Each with the other names it goes by, also in French and Portuguese. The first is shown.
_KNOWN: Final[tuple[tuple[str, ...], ...]] = tuple(
    tuple(names.split("|"))
    for names in (
        # Languages
        "Python", "C++", "C#", "C", "Java", "JavaScript", "TypeScript", "Golang|Go", "Rust",
        "Scala", "Kotlin", "Swift", "R", "MATLAB", "Julia", "SQL", "NoSQL", "Bash|Shell scripting",
        "Perl", "Ruby", "PHP", "Haskell", "OCaml", "F#", "VBA", "Excel", "kdb+|kdb|q/kdb+", "SAS",
        "Assembly|Assembler", "Verilog|SystemVerilog", "VHDL", "Solidity", "HTML", "CSS", "Lua",
        # Frameworks and libraries
        "React|React.js|ReactJS", "Angular", "Vue.js|Vue", "Node.js|NodeJS", "Next.js", "Django",
        "Flask", "FastAPI", "Spring Boot|SpringBoot|Spring", ".NET|ASP.NET", "PyTorch",
        "TensorFlow", "JAX", "Keras", "Scikit-Learn|sklearn", "XGBoost", "LightGBM", "CatBoost",
        "pandas", "NumPy", "SciPy", "Polars", "Qt", "Hugging Face|HuggingFace", "LangChain",
        "OpenCV", "OpenGL", "Vulkan", "CUDA", "OpenCL", "DirectX", "Metal API", "Unity",
        "Unreal Engine|Unreal",
        # Data and infrastructure
        "Spark|PySpark|Apache Spark", "Hadoop", "Kafka", "Airflow", "dbt", "Snowflake",
        "Databricks", "BigQuery", "PostgreSQL|Postgres", "MySQL", "MongoDB", "Redis", "Oracle DB",
        "Elasticsearch", "Docker", "Kubernetes|K8s", "Terraform", "Ansible", "Jenkins", "Git",
        "GitLab CI|GitLab", "GitHub Actions", "CI/CD", "Linux|Unix", "AWS|Amazon Web Services",
        "Azure", "Google Cloud|GCP|Google Cloud Platform", "Grafana", "Prometheus", "Tableau",
        "Power BI", "MLflow", "Slurm",
        # Hardware and robotics
        "FPGA", "STM32", "Arduino", "RTOS|FreeRTOS", "ROS|ROS2|ROS 2", "Simulink", "Gazebo",
        "CAN bus", "MQTT", "SolidWorks", "CATIA",
        # Methods
        "Machine Learning|Apprentissage automatique|Aprendizado de máquina", "Deep Learning",
        "Reinforcement Learning", "NLP|Natural Language Processing|TALN", "Computer Vision",
        "LLMs|LLM|Large Language Models", "Time Series|Time-Series|Séries temporelles",
        "Statistics|Statistiques|Estatística", "Probability|Probabilités|Probabilidade",
        "Linear Algebra|Algèbre linéaire", "Stochastic Calculus|Calcul stochastique",
        "Econometrics|Économétrie", "Optimization|Optimisation numérique", "Monte Carlo",
        "Numerical Methods|Méthodes numériques", "Derivatives Pricing", "Options Pricing",
        "Data Structures|Structures de données", "Algorithms|Algorithmes|Algorithmique",
        "Distributed Systems|Systèmes distribués", "Multithreading|Multi-threading|Concurrency",
        "TCP/IP", "Microservices", "REST API|RESTful|REST", "GraphQL", "gRPC",
        "Automated Testing|Unit Testing|Tests unitaires", "Embedded Systems|Systèmes embarqués",
        "Agile|Scrum", "Bloomberg",
    )
)  # fmt: skip
_MAX_CHARS = 20_000
# What is written like a tool and is another thing: a part of a product, the network of the
# banks, and a season, next to a year, another season, or what happens then.
_SEASON = "(?i:summer|fall|autumn|winter)"
_AND = "(?:[ /,&-]+(?:and |or |to )?)"
_THEN = "(?i:weeks?|semester|term|break|quarter|insight|interns?|internships?|graduates?)"
_NO_TOOL = re.compile(
    rf"\bUnity Catalog\b|\bSWIFT\b|\b{_SEASON}{_AND}Spring\b"
    rf"|\bSpring(?=[ '’-]*(?:20)?\d\d\b| {_THEN}\b|{_AND}{_SEASON}\b)"
)
# Words that are a tool only on a line about their kind: not "the assembly line", nor "in Spring".
_ONLY_WITH: Final = {
    "Spring": re.compile(
        r"\b(?:java|kotlin|hibernate|jpa|jee|j2ee|jakarta|angular|framework|micro-?services?"
        r"|back[- ]?end)\b",
        re.IGNORECASE,
    ),
    "Assembly": re.compile(
        r"(?<!\w)(?:c|c\+\+|rust|languages?|langages?|x86(?:-64)?|arm|risc-?v|low-level|bas niveau"
        r"|compilers?|firmware|embedded)(?![\w+#])",
        re.IGNORECASE,
    ),
}


_WORD_RE: Final = re.compile(r"\w+")


@dataclass(frozen=True)
class _Name:
    """One name of a tool: the tool that is shown for it, and how a text has it at least."""

    shown: str
    name: str
    key: str


@lru_cache(maxsize=8)
def _names_for(skills: tuple[str, ...], *, are_alone: bool = False) -> Mapping[str, list[_Name]]:
    """
    The names to look for, by their first word: those that are known, unless the skills are
    looked for alone, and the skills of a person that are not.
    """
    taken = {nfkd_key(name) for names in _KNOWN for name in names}
    own = [
        (skill, *spellings_of(skill))
        for skill in skills
        if taken.isdisjoint(map(nfkd_key, spellings_of(skill)))
    ]
    names: dict[str, list[_Name]] = {}
    for tool in own if are_alone else (*_KNOWN, *own):
        for name in dict.fromkeys(tool):
            key = nfkd_key(name)
            if first := _WORD_RE.search(key):
                names.setdefault(first[0], []).append(_Name(tool[0], name, key))
    return names


def tool_skills(profile: Mapping[str, Any]) -> tuple[str, ...]:
    """The skills of a person that are tools or methods, by their English names."""
    skills = profile.get("skills")
    names = (
        extract_localized_str(skill.get("name"), "en")
        for skill in (skills if isinstance(skills, list) else [])
        if isinstance(skill, Mapping) and skill.get("category") != "soft_skill"
    )
    return tuple(filter(None, names))


def _is_on(line: str, name: str) -> bool:
    """Whether a line names a tool, and not only an ordinary word that is written like it."""
    kind = _ONLY_WITH.get(name)
    return is_in_text(name, line) and (kind is None or kind.search(line) is not None)


def _named_in(text: str, names: Mapping[str, Sequence[_Name]]) -> tuple[str, ...]:
    # Line by line, because to look for each name in a whole text takes much longer.
    told = _NO_TOOL.sub("-", text[:_MAX_CHARS])
    lines = [(line, nfkd_key(line)) for line in told.split("\n")]
    words = {word for _, plain in lines for word in _WORD_RE.findall(plain)}
    named: dict[str, tuple[int, int]] = {}
    for tool in (tool for first in words & names.keys() for tool in names[first]):
        for number, (line, plain) in enumerate(lines):
            # "Go to market" and "R&D" name no language.
            if tool.key in plain and _is_on(line, tool.name):
                word = re.search(rf"(?<!\w){re.escape(tool.key)}", plain)
                place = (number, word.start() if word else 0)
                named[tool.shown] = min(place, named.get(tool.shown, place))
                break
    return tuple(sorted(named, key=lambda shown: (named[shown], shown)))


def tools_in(text: str, skills: tuple[str, ...] = ()) -> tuple[str, ...]:
    """The tools and methods that a text names, in the order in which it does."""
    return _named_in(text, _names_for(skills))


def has_own_tools(skills: tuple[str, ...]) -> bool:
    """Whether somebody has skills that are none of the known tools."""
    return bool(_names_for(skills, are_alone=True))


def own_tools_in(text: str, skills: tuple[str, ...]) -> tuple[str, ...]:
    """The skills of a person that a text names, and that are none of the known tools."""
    return _named_in(text, _names_for(skills, are_alone=True))


def proven_by(career: Career, tools: Sequence[str]) -> frozenset[str]:
    """Which of these tools the Career Database proves, under any of their names."""
    names = {known[0]: known for known in _KNOWN}
    return frozenset(
        tool for tool in tools if any(find_tool(name, career) for name in names.get(tool, (tool,)))
    )
