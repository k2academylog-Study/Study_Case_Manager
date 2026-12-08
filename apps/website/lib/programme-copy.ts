export type ProgrammeCopy = { overview: string; suitedFor: string; focus: [string, string][] };
export const programmeCopy: Record<string, ProgrammeCopy> = {
  "cbse-classes-6-8": {
    overview: "The middle-school years are a chance to build the understanding and routines that later learning depends on. This pathway focuses on making ideas approachable, encouraging questions and helping students connect classroom topics with examples they can explain in their own words.",
    suitedFor: "Students in Classes 6–8 who want to strengthen their school subjects, become more comfortable with new concepts and develop a more consistent approach to homework and revision.",
    focus: [["Strong fundamentals", "Revisit the building blocks of a topic and connect them to the next idea, with room to ask questions along the way."], ["Useful learning habits", "Practise reading questions carefully, organizing working steps and returning to a topic for short, focused revision."], ["Confidence to participate", "Encourage students to explain their thinking, identify what they do not yet understand and become more active in their learning."]],
  },
  "cbse-classes-9-10": {
    overview: "Secondary-school learning brings greater depth and the need to connect topics across the year. This pathway combines conceptual understanding with purposeful practice, helping students organize revision and become more confident in how they approach school assessments and board preparation.",
    suitedFor: "Students in Classes 9–10 looking for subject support, more structured revision or help turning familiar classroom ideas into clear, complete answers.",
    focus: [["Connected understanding", "Link new topics with earlier concepts so that students can recognize the reasoning behind a method or explanation."], ["Clear answer writing", "Develop careful question reading, logical working and the habit of checking whether an answer addresses what was asked."], ["Planned revision", "Use practice and review to identify the topics that need another explanation and give revision a practical order."]],
  },
  "cbse-classes-11-12": {
    overview: "Senior-secondary study calls for deeper understanding and more independent preparation. This pathway supports students as they work through advanced subject ideas, develop more confident problem-solving methods and organize revision around the demands of their chosen subjects.",
    suitedFor: "Students in Classes 11–12 seeking focused support in the subjects available through the academy, with a study plan that considers their school priorities and longer-term goals.",
    focus: [["Depth in the subject", "Work through the assumptions, relationships and reasoning behind advanced concepts instead of relying on a memorized sequence alone."], ["Application and explanation", "Practise selecting an approach, presenting a solution clearly and explaining why a method is appropriate for the question."], ["Independent study", "Build a revision routine that makes space for reviewing notes, attempting questions and bringing specific doubts back for discussion."]],
  },
  jee: {
    overview: "Engineering entrance preparation benefits from connecting mathematical and scientific ideas with thoughtful problem solving. This pathway focuses on conceptual depth, interpreting a question carefully and reviewing the decisions behind a solution, alongside consistent practice in Mathematics, Physics and Chemistry.",
    suitedFor: "Students working towards engineering entrance goals who want to strengthen their concepts and discuss a preparation routine that fits their current school stage.",
    focus: [["Conceptual connections", "Explore how related ideas work together and identify the information that matters before choosing a problem-solving method."], ["Purposeful problem solving", "Work on breaking a question into manageable steps, comparing possible approaches and checking the reasoning behind an answer."], ["Reviewing mistakes", "Use incorrect or incomplete attempts to find gaps in understanding, then revisit those concepts with a more focused practice plan."]],
  },
  neet: {
    overview: "Medical entrance preparation brings together detailed subject understanding and careful application. This pathway connects Physics, Chemistry and Biology with consistent practice and revision, helping students recognize the difference between a familiar topic and an idea they can explain accurately.",
    suitedFor: "Students working towards medical entrance goals who want subject-focused guidance and a practical way to organize learning, practice and revision alongside school study.",
    focus: [["Subject clarity", "Strengthen the meaning behind key concepts and relationships, with attention to the details that can change how a question is understood."], ["Accuracy in practice", "Develop the habit of reading each question carefully, evaluating the options and reviewing the explanation behind the chosen answer."], ["Consistent revision", "Return to important topics regularly and use practice outcomes to decide where another explanation or a more focused review may help."]],
  },
  foundation: {
    overview: "Foundation learning gives curiosity a practical direction. By strengthening mathematical thinking, scientific understanding and reasoning, this pathway helps students approach new ideas with greater confidence while building habits that can support later academic choices.",
    suitedFor: "Students who want to deepen their understanding beyond an isolated answer, develop reasoning skills and discuss an age-appropriate starting point with the academy.",
    focus: [["Curiosity and exploration", "Ask why an idea works, explore examples and connect a new topic with familiar observations and earlier learning."], ["Reasoning skills", "Practise identifying patterns, explaining a choice and working through a question in a logical sequence of steps."], ["A stronger starting point", "Build conceptual understanding and steady learning habits that can support the demands of the next stage of school study."]],
  },
};
