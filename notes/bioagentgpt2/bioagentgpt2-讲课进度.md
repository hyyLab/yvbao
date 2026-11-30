# bioagentgpt2 讲课进度

> 2026-11-23 第一节课。按 notes/bioagentgpt2-系统流程讲解稿.md 讲,互动式(见 notes/teaching-rules.md)。

## 已讲完
- 第一幕全链:main.py:275 create_task → enqueue → WorkerManager._loop(tasks.py:186) → execute_start(108) → build_task_state(53) → runtime.start(graph.py:807) → checkpoint
- GraphRuntime 初始化(graph.py:791-802):SqliteSaver 是什么、checkpointer 编译时挂上、interrupt_before 三节点
- task_id 双重身份:任务表主键 + checkpoint thread_id(graph.py:805 config)
- recursion_limit=60 的作用(防图绕圈)
- human_approval_node(graph.py:542-564)逐行讲完
- _delta(graph.py:44)拆解 + append 通道概念(state.py Annotated[list, operator.add])
- 三个状态:task_status / current_stage / checkpoint,各自存哪、谁写谁读、审批时的变化
- 审批时间线:interrupt 停在门口 → 前端弹框 → approve 接口(main.py:332) → enqueue(resume) → execute_resume → 图恢复跑 human_approval

## 下节课从这开始
- research_manager 节点(graph.py:271):调度员怎么选下一站
- 之后:workflow 节点、evidence、reviewer、report、approve/resume 回路、react.py、registry.py

## 第六讲(2026-11-23 晚,教案 6.md:LLM、Prompt 与 Tool Calling)已讲
- 开场:自然语言 vs 结构化调用,Tool Calling 的意义
- _manager_context(graph.py:116):上下文打包,最近 8 条观察 + 7000 字符截断
- temperature:config.py Settings.llm_temperature=0.1 → llm.py:32 ChatOpenAI;温度=随机性旋钮,0.1 稳但非确定,0 也不 100%(服务端抖动)
- OpenAI 兼容接口(llm.py:19):base_url/api_key/model 三配置;没 key → None → 确定性策略,model_driven=False
- SystemMessage vs HumanMessage;system 优先级高但只是「更倾向」
- MANAGER_TOOL_SCHEMA(graph.py:64):stage(11 枚举)+reason,required,additionalProperties:false;bind_tools 把 Schema 发给模型
- MANAGER_ALLOWED(graph.py:130):按 checkpoint 分组的白名单;Schema 管格式,allowlist 管位置
- _deterministic_manager_decision(graph.py:139):规则版调度员,三用途(无 key 主力/选错兜底/报错降级);source=llm vs deterministic_xxx
- _manager_checkpoint(graph.py:112):state.get(...) or "" 的 or 惯用法;get 第二参数 set() 防御式写法(None 不能做 in)
- extract_tool_calls(llm.py:46):申请单(name+args+id),模型只提议不执行
- registry.py validate_args(108):工具名→白名单→Pydantic 三步校验
- 模型调度的意义:流程不固定,「看情况」的判断写 if-else 会爆炸;带栏杆的跑道

## 第六讲续(2026-11-24 凌晨,已讲)
- extract_tool_calls(llm.py:41)逐行讲完:getattr 默认值、列表推导式书写顺序(元素→for→if)、calls 是「字典组成的列表」、c.get 补默认值防 KeyError
- registry.py invoke(107)逐行讲完:四参数、元组解包、三步校验不过直接失败、handler 必须返回 dict、异常保险丝
- registry 双重身份:登记处 + 安检门,唯一有执行权的地方
- 系统提示词(graph.py:176-184)五条约束;第 182 行 sorted(allowed) 动态拼进提示词
- MANAGER_ALLOWED(graph.py:90-109)白名单结构:键=checkpoint,值=允许的下一站集合;管「时机」
- 语义安全检查(graph.py:204-232)逐行讲完:is_fastq 事实判断(206-207)→ 四道检查(208-228,三道围 FASTQ 转)→ 229 放行 source=llm → 230-232 异常兜底 deterministic_llm_error
- _deterministic_manager_decision(graph.py:139-159)托底逻辑:按 checkpoint 查表的死规则地图,三用途(主力/备胎/降级)
- 现场判断练习五例全过(教案第六节);结论「合法 JSON ≠ 当前可用,格式/权限/语义三层门」
- 核心句:模型有提议权没有执行权;带栏杆的跑道

## 第六讲剩下没讲的
- manager_decision 事件字段(checkpoint/requested_stage/next_stage/source)
- 教案第七节:课末检查、作业

## 下节课从这开始
- manager_decision 事件字段 → 教案第七节课末检查、作业 → 之后 react.py(agent 执行循环)、workflow/evidence/reviewer/report 节点、approve/resume 回路

## 老大的特点(讲课相关)
- 要把听的人当对项目一无所知:先讲初始化/来源,再讲用法
- 要带他逐行看代码,不是自己念完
- 答对会贴到课上;会主动说「不清楚」要求重讲
- 每步讲完问「清楚了吗」,他确认了再走
