// Starter assessments for common roles (Careers brief §7). A manager COPIES one into a vacancy's draft and adapts it;
// nothing is applied automatically, and every vacancy keeps its own versioned assessment and rubric.
export type TItem = { kind: "mcq" | "short" | "written" | "scenario" | "practical"; competency: string; prompt: string; options?: string[]; answerKey?: string; maxPoints: number; guide?: string; section?: string | null; wordLimit?: number | null };
export type Template = { key: string; label: string; objectives: string; timeLimitMin: number; passMark: number; rubric: { key: string; label: string; weight: number }[]; items: TItem[] };

export const TEMPLATES: Template[] = [
  { key: "instructor", label: "Instructor / Programme Tutor", objectives: "Subject knowledge, explaining to beginners, teaching method, feedback and professional judgement.", timeLimitMin: 45, passMark: 60,
    rubric: [{ key: "subject", label: "Subject-matter knowledge", weight: 30 }, { key: "explaining", label: "Explaining technical concepts", weight: 25 }, { key: "method", label: "Teaching methodology", weight: 20 }, { key: "feedback", label: "Assessment and feedback", weight: 15 }, { key: "judgement", label: "Professional judgement", weight: 10 }],
    items: [
      { kind: "written", competency: "explaining", prompt: "Choose one topic from the programme you want to teach and explain it to a complete beginner in under 250 words.", maxPoints: 10, guide: "Accurate, plain language, a concrete example or analogy, checks understanding." },
      { kind: "scenario", competency: "method", prompt: "A one-on-one student has missed two sessions and is behind on a practical task. Describe how you would plan the next session.", maxPoints: 10, guide: "Diagnoses the gap, adapts the plan, sets small achievable goals, keeps the student motivated." },
      { kind: "written", competency: "feedback", prompt: "A student submits work with a serious mistake but good effort. Write the feedback you would give them.", maxPoints: 10, guide: "Specific, kind, actionable, separates effort from outcome, gives a next step." },
      { kind: "practical", competency: "subject", prompt: "Describe a small hands-on exercise for your subject that a learner could finish in one hour, with the steps and how you would check it.", maxPoints: 10, guide: "Technically correct, realistic scope, clear success criteria." },
      { kind: "scenario", competency: "judgement", prompt: "A student asks you to complete their graded assignment for them. How do you respond?", maxPoints: 10, guide: "Declines, upholds integrity, redirects to support." },
    ] },
  { key: "developer", label: "Software Developer", objectives: "Programming fundamentals, code quality, debugging, architecture and security awareness.", timeLimitMin: 60, passMark: 65,
    rubric: [{ key: "fundamentals", label: "Programming fundamentals", weight: 25 }, { key: "debugging", label: "Debugging and problem-solving", weight: 25 }, { key: "architecture", label: "Software architecture", weight: 20 }, { key: "security", label: "Security awareness", weight: 15 }, { key: "quality", label: "Code quality", weight: 15 }],
    items: [
      { kind: "mcq", competency: "fundamentals", prompt: "What is the time complexity of looking up a key in a hash map, on average?", options: ["O(1)", "O(log n)", "O(n)", "O(n²)"], answerKey: "O(1)", maxPoints: 5 },
      { kind: "practical", competency: "debugging", prompt: "A function that should return the sum of an array returns NaN for some inputs. List the steps you would take to find and fix the cause.", maxPoints: 10, guide: "Reproduces, isolates input, checks types and empty values, adds a test." },
      { kind: "written", competency: "architecture", prompt: "Design a simple API for booking one-on-one classes. Describe the main resources and how you would avoid double-booking.", maxPoints: 10, guide: "Sensible resources, constraints or transactions for double-booking, clear reasoning." },
      { kind: "mcq", competency: "security", prompt: "Which is the best defence against SQL injection?", options: ["Parameterised queries", "Escaping quotes by hand", "Hiding error messages", "Using POST instead of GET"], answerKey: "Parameterised queries", maxPoints: 5 },
      { kind: "written", competency: "quality", prompt: "What makes code easy for another developer to review and maintain? Give three concrete practices.", maxPoints: 10 },
    ] },
  { key: "cloud", label: "Cloud / DevOps Engineer", objectives: "Cloud architecture, deployment, CI/CD, containers, infrastructure as code, monitoring and reliability.", timeLimitMin: 60, passMark: 65,
    rubric: [{ key: "architecture", label: "Cloud architecture", weight: 25 }, { key: "delivery", label: "CI/CD and deployment", weight: 25 }, { key: "containers", label: "Containers and IaC", weight: 20 }, { key: "operations", label: "Monitoring and incident response", weight: 20 }, { key: "security", label: "Security and reliability", weight: 10 }],
    items: [
      { kind: "written", competency: "architecture", prompt: "Design a highly available web application on AWS or Azure for a small school. Name the main services and why.", maxPoints: 10 },
      { kind: "practical", competency: "delivery", prompt: "Outline a CI/CD pipeline for a web app: the stages, what each checks, and how you would roll back a bad release.", maxPoints: 10 },
      { kind: "mcq", competency: "containers", prompt: "Which file describes how to build a Docker image?", options: ["Dockerfile", "docker-compose.yml", "package.json", "values.yaml"], answerKey: "Dockerfile", maxPoints: 5 },
      { kind: "scenario", competency: "operations", prompt: "At 2 a.m. error rates jump after a deployment. Describe your first 30 minutes.", maxPoints: 10, guide: "Assess impact, communicate, roll back or mitigate, gather evidence, follow-up review." },
      { kind: "short", competency: "security", prompt: "Name one practice that limits the damage if a cloud access key leaks.", maxPoints: 5 },
    ] },
  { key: "cybersecurity", label: "Cybersecurity Professional", objectives: "Security fundamentals, threats, risk, secure design, incident response and ethical judgement. No live testing is ever requested.", timeLimitMin: 50, passMark: 65,
    rubric: [{ key: "fundamentals", label: "Security fundamentals", weight: 25 }, { key: "threats", label: "Threat identification and risk", weight: 25 }, { key: "design", label: "Secure system design", weight: 20 }, { key: "response", label: "Incident response", weight: 20 }, { key: "ethics", label: "Ethical and legal judgement", weight: 10 }],
    items: [
      { kind: "mcq", competency: "fundamentals", prompt: "Which principle means giving users only the access they need?", options: ["Least privilege", "Defence in depth", "Separation of duties", "Security by obscurity"], answerKey: "Least privilege", maxPoints: 5 },
      { kind: "written", competency: "threats", prompt: "List the three most likely threats to a small online school's student portal and how you would rank their risk.", maxPoints: 10 },
      { kind: "written", competency: "design", prompt: "How would you design secure sign-in for staff without passwords being reused?", maxPoints: 10 },
      { kind: "scenario", competency: "response", prompt: "A staff member reports a convincing phishing email they clicked. What do you do, in order?", maxPoints: 10 },
      { kind: "scenario", competency: "ethics", prompt: "You notice a vulnerability in a third-party website you do not have permission to test. What do you do?", maxPoints: 10, guide: "Does not exploit or test; reports responsibly through the owner's disclosure channel." },
    ] },
  { key: "marketing", label: "Digital Marketing Professional", objectives: "Strategy, audience research, campaigns, content, analytics, conversion and advertising.", timeLimitMin: 45, passMark: 60,
    rubric: [{ key: "strategy", label: "Marketing strategy", weight: 25 }, { key: "audience", label: "Audience research", weight: 20 }, { key: "campaigns", label: "Campaign planning and content", weight: 25 }, { key: "analytics", label: "Analytics and conversion", weight: 20 }, { key: "ads", label: "Advertising knowledge", weight: 10 }],
    items: [
      { kind: "written", competency: "strategy", prompt: "Outline a 3-month plan to grow applications to a new programme with a modest budget.", maxPoints: 10 },
      { kind: "written", competency: "audience", prompt: "How would you find out what prospective students in your market worry about before enrolling?", maxPoints: 10 },
      { kind: "practical", competency: "campaigns", prompt: "Write a short social post announcing a programme, and say which audience and channel it is for.", maxPoints: 10 },
      { kind: "scenario", competency: "analytics", prompt: "A landing page gets many visits but few applications. What would you measure and change first?", maxPoints: 10 },
      { kind: "mcq", competency: "ads", prompt: "What does CPC stand for?", options: ["Cost per click", "Clicks per campaign", "Cost per conversion", "Customer purchase cost"], answerKey: "Cost per click", maxPoints: 5 },
    ] },
  { key: "admissions", label: "Admissions / Student Support", objectives: "Communication, service, problem-solving, judgement and confidentiality in student scenarios.", timeLimitMin: 35, passMark: 60,
    rubric: [{ key: "communication", label: "Communication", weight: 30 }, { key: "service", label: "Customer service", weight: 25 }, { key: "problem", label: "Problem-solving", weight: 20 }, { key: "confidentiality", label: "Confidentiality and judgement", weight: 25 }],
    items: [
      { kind: "practical", competency: "communication", prompt: "Reply to a parent who writes: 'I paid yesterday but my son cannot sign in.' Write the message you would send.", maxPoints: 10 },
      { kind: "scenario", competency: "service", prompt: "A prospective student is unsure which programme suits them. How do you guide the conversation?", maxPoints: 10 },
      { kind: "scenario", competency: "problem", prompt: "Two students were given the same class time with one instructor. How do you resolve it?", maxPoints: 10 },
      { kind: "scenario", competency: "confidentiality", prompt: "A caller says they are a student's employer and asks for the student's grades. What do you do?", maxPoints: 10, guide: "Does not disclose; verifies identity and consent; follows policy." },
    ] },
  { key: "finance", label: "Finance Officer", objectives: "Accuracy, reconciliation, record keeping, controls and confidentiality, with numerical exercises.", timeLimitMin: 45, passMark: 70,
    rubric: [{ key: "accuracy", label: "Financial accuracy", weight: 30 }, { key: "reconciliation", label: "Reconciliation", weight: 25 }, { key: "controls", label: "Financial controls", weight: 25 }, { key: "records", label: "Record keeping and confidentiality", weight: 20 }],
    items: [
      { kind: "short", competency: "accuracy", prompt: "A programme costs ₦600,000 paid in three equal parts. How much is each part, in naira (digits only)?", answerKey: "200000", maxPoints: 5 },
      { kind: "practical", competency: "reconciliation", prompt: "Bank shows ₦1,450,000 received; records show ₦1,500,000 expected. List how you would find the difference.", maxPoints: 10 },
      { kind: "written", competency: "controls", prompt: "Describe two controls that stop one person from both recording and approving a refund.", maxPoints: 10 },
      { kind: "scenario", competency: "records", prompt: "A colleague asks you to email the full list of student payments to their personal address. What do you do?", maxPoints: 10 },
    ] },
  { key: "management", label: "Management / Leadership", objectives: "Strategy, operational planning, decisions, leadership, accountability and communication.", timeLimitMin: 50, passMark: 65,
    rubric: [{ key: "strategy", label: "Strategic thinking", weight: 25 }, { key: "operations", label: "Operational planning", weight: 20 }, { key: "decisions", label: "Decision-making", weight: 20 }, { key: "leadership", label: "Leadership and accountability", weight: 20 }, { key: "communication", label: "Communication", weight: 15 }],
    items: [
      { kind: "written", competency: "strategy", prompt: "What three priorities would you set for the Academy's first year in a new department, and why?", maxPoints: 10 },
      { kind: "practical", competency: "operations", prompt: "Plan the launch of a new programme in 8 weeks: milestones, owners and risks.", maxPoints: 10 },
      { kind: "scenario", competency: "decisions", prompt: "Two senior staff disagree on a policy that affects students. How do you decide?", maxPoints: 10 },
      { kind: "scenario", competency: "leadership", prompt: "A project you lead missed its deadline. How do you report it and what do you change?", maxPoints: 10 },
      { kind: "written", competency: "communication", prompt: "Write a short message to staff announcing a change in working hours.", maxPoints: 10 },
    ] },
];
