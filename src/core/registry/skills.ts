// Global skill dictionary: canonical name | category | aliases.
// Related technologies are separate entries on purpose (Java ≠ JavaScript, React ≠ React Native).
const RAW = `
JavaScript|language|JS,ECMAScript,ES6
TypeScript|language|TS
Python|language|Python3
Java|language|
Kotlin|language|
Swift|language|
Objective-C|language|ObjC
C|language|
C++|language|CPP
C#|language|CSharp,C Sharp
Go|language|Golang
Rust|language|
Ruby|language|
PHP|language|
Scala|language|
Elixir|language|
Erlang|language|
Haskell|language|
Clojure|language|
Dart|language|
R|language|
MATLAB|language|
Julia|language|
Perl|language|
Lua|language|
Bash|language|Shell,Shell scripting
PowerShell|language|
SQL|language|
HTML|language|HTML5
CSS|language|CSS3
Sass|language|SCSS
GraphQL|language|
Solidity|language|
Zig|language|
React|framework|React.js,ReactJS
React Native|framework|
Next.js|framework|NextJS,Next
Vue.js|framework|Vue,VueJS
Nuxt|framework|Nuxt.js
Angular|framework|Angular 2+
AngularJS|framework|
Svelte|framework|SvelteKit
Solid.js|framework|SolidJS
Remix|framework|
Astro|framework|
Node.js|framework|Node,NodeJS
Express|framework|Express.js,ExpressJS
NestJS|framework|Nest.js
Fastify|framework|
Deno|framework|
Bun|framework|
Django|framework|
Flask|framework|
FastAPI|framework|
Spring Boot|framework|
Spring|framework|Spring Framework
Ruby on Rails|framework|Rails,RoR
Laravel|framework|
Symfony|framework|
ASP.NET|framework|ASP.NET Core
.NET|framework|dotnet,.NET Core
Flutter|framework|
SwiftUI|framework|
Jetpack Compose|framework|
Electron|framework|
Tauri|framework|
Redux|library|
Tailwind CSS|library|Tailwind,TailwindCSS
Bootstrap|library|
jQuery|library|
D3.js|library|D3
Three.js|library|
Pandas|library|
NumPy|library|
SciPy|library|
scikit-learn|library|sklearn,scikit learn
Matplotlib|library|
TensorFlow|ml|
TensorFlow Lite|ml|TFLite
PyTorch|ml|Torch
Keras|ml|
JAX|ml|
Hugging Face|ml|HuggingFace,Hugging Face Transformers
LangChain|ml|
LangGraph|ml|
LlamaIndex|ml|
OpenAI API|ml|
Retrieval-Augmented Generation|ml|RAG
Model Context Protocol|ml|MCP
Hybrid Search|ml|
Vector Databases|ml|Vector DB
Large Language Models|ml|LLM,LLMs
Prompt Engineering|ml|
Machine Learning|ml|ML
Deep Learning|ml|
Natural Language Processing|ml|NLP
Computer Vision|ml|CV
Reinforcement Learning|ml|RL
MLOps|ml|
XGBoost|ml|
OpenCV|ml|
PostgreSQL|database|Postgres,psql
MySQL|database|
MariaDB|database|
SQLite|database|
Microsoft SQL Server|database|MSSQL,SQL Server
Oracle Database|database|Oracle DB
MongoDB|database|Mongo
Redis|database|
Cassandra|database|
DynamoDB|database|
Elasticsearch|database|Elastic Search
OpenSearch|database|
Neo4j|database|
Snowflake|database|
BigQuery|database|
Redshift|database|
ClickHouse|database|
Supabase|database|
Firebase|database|
Pinecone|database|
pgvector|database|
Amazon Web Services|cloud|AWS
Google Cloud Platform|cloud|GCP,Google Cloud
Microsoft Azure|cloud|Azure
AWS Lambda|cloud|Lambda
Amazon S3|cloud|S3
Amazon EC2|cloud|EC2
Cloudflare|cloud|Cloudflare Workers
Vercel|cloud|
Heroku|cloud|
Docker|devops|
Kubernetes|devops|K8s
Helm|devops|
Terraform|devops|
Pulumi|devops|
Ansible|devops|
Jenkins|devops|
GitHub Actions|devops|
GitLab CI|devops|GitLab CI/CD
CircleCI|devops|
CI/CD|devops|Continuous Integration
Linux|devops|
Nginx|devops|
Prometheus|devops|
Grafana|devops|
Datadog|devops|
OpenTelemetry|devops|
Kafka|data|Apache Kafka
RabbitMQ|data|
Apache Spark|data|Spark,PySpark
Apache Airflow|data|Airflow
dbt|data|
Hadoop|data|
Tableau|data|
Power BI|data|PowerBI
Looker|data|
Excel|tool|Microsoft Excel
Git|tool|
GitHub|tool|
Jira|tool|
Confluence|tool|
Figma|design|
Sketch|design|
Adobe Photoshop|design|Photoshop
Adobe Illustrator|design|Illustrator
UX Design|design|User Experience
UI Design|design|User Interface Design
REST APIs|methodology|REST,RESTful APIs,RESTful
gRPC|methodology|
WebSockets|methodology|WebSocket
Microservices|methodology|
System Design|methodology|
Distributed Systems|methodology|
Event-Driven Architecture|methodology|
Test-Driven Development|methodology|TDD
Unit Testing|methodology|
Agile|methodology|
Scrum|methodology|
Kanban|methodology|
Object-Oriented Programming|methodology|OOP
Functional Programming|methodology|
Data Structures|methodology|
Algorithms|methodology|
Jest|tool|
Vitest|tool|
Cypress|tool|
Playwright|tool|
Selenium|tool|
pytest|tool|
JUnit|tool|
Webpack|tool|
Vite|tool|
OAuth|methodology|OAuth 2.0,OAuth2
Cybersecurity|methodology|Information Security,InfoSec
Accessibility|methodology|a11y,WCAG
Leadership|soft|
Communication|soft|
Mentoring|soft|Mentorship
Project Management|soft|
Product Management|soft|
Stakeholder Management|soft|
Technical Writing|soft|
`;

export interface SkillEntry {
  name: string;
  category: string;
  aliases: string[];
}

export const SKILLS: SkillEntry[] = RAW.trim()
  .split('\n')
  .map((line) => {
    const [name, category, aliases] = line.split('|');
    return { name, category, aliases: aliases ? aliases.split(',').map((a) => a.trim()) : [] };
  });

const BY_TERM = new Map<string, SkillEntry>();
for (const s of SKILLS) for (const t of [s.name, ...s.aliases]) BY_TERM.set(t.toLowerCase(), s);

/** Exact (case-insensitive) lookup by canonical name or alias. Never fuzzy. */
export const lookupSkill = (term: string) => BY_TERM.get(term.trim().toLowerCase());

/** Every dictionary term, longest first, for scanning free text. */
export const SKILL_TERMS = [...BY_TERM.keys()].sort((a, b) => b.length - a.length);
