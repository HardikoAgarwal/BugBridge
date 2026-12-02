QA_GROUP = "qa"


def user_group(user_id: int) -> str:
    return f"user{user_id}"


def project_group(project_id: int) -> str:
    return f"project{project_id}"
